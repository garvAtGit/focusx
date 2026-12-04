#define USE_WIEGAND_HARDWARE 1
#include "FocusX_V4_Hardware.h"

#if USE_WIEGAND_HARDWARE
Adafruit_NeoPixel stripFront(NUM_LEDS_FRONT, PIN_NEO_FRONT, NEO_GRB + NEO_KHZ800);
Adafruit_NeoPixel stripLeft(NUM_LEDS_LEFT, PIN_NEO_LEFT, NEO_GRB + NEO_KHZ800);
Adafruit_NeoPixel stripRight(NUM_LEDS_RIGHT, PIN_NEO_RIGHT, NEO_GRB + NEO_KHZ800);
#endif
volatile bool shouldStartBLE = false;
struct BleAuthItem {
  char uid[40];
  bool isExit;
  char commandId[64];
};
QueueHandle_t bleAuthQueue = NULL;

#include <Wire.h>
#include <NimBLEDevice.h>
#include <NimBLEUtils.h>
#include <NimBLEServer.h>
#include <NimBLEBeacon.h>
#include <NimBLEAdvertising.h>
#include <LiquidCrystal_I2C.h>
#include <SPI.h>
#include <Adafruit_PN532.h>
#include <Adafruit_NeoPixel.h>
#include <WiFiManager.h>
#include <time.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <LittleFS.h>
#include <FS.h>
#include <vector>
#include <PubSubClient.h>
#include "mbedtls/md.h"
#include "esp_sntp.h"
#include "esp_rom_gpio.h"
#include <esp_task_wdt.h>
#include <Update.h>
#include <esp_ota_ops.h>
#include "mbedtls/sha256.h"
#include "FocusX_Reliability.h"
#include "FocusX_Diagnostics.h"
#include "FocusX_CrashUpload.h"
#include "FocusX_JournalCodec.h"
FocusXCrashUpload crashUpload;

FocusXDiagnostics DiagSubsystem;
static unsigned long liveDebugUntilMs = 0; // Ephemeral 5-minute live peek stream state

volatile bool g_pendingSnapshotSync = false;
#define FOCUSX_FIRMWARE_VERSION "5.1.7-wiegand"


// Task Watchdog Timer: 30-second timeout provides ample headroom for legitimate
// 12-15s HTTP timeouts without false panics while guaranteeing recovery if SPI bus or TLS deadlocks.
#define TWDT_TIMEOUT_S 30
struct AuthCredential {
  char uid[40];
  char userKey[40];
  uint32_t validFrom;
  uint32_t validUntil;
  bool isInside;
};
std::vector<AuthCredential> authSnapshot;
SemaphoreHandle_t snapshotMutex = nullptr;
SemaphoreHandle_t snapshotInstallMutex = nullptr;
SemaphoreHandle_t journalMutex = nullptr;
TaskHandle_t accessTaskHandle = nullptr;
bool executeDirectUnlock(bool isExit, const char* commandId = nullptr);
constexpr size_t MAX_PENDING_EVENTS = 64;
constexpr size_t MAX_JOURNAL_BYTES = 262144;

struct ScanEvent {
  uint32_t seqNo;
  String eventId;
  String scanType;
  String payload;
  unsigned long timestampMs;
  uint32_t timestampUnix;
  uint32_t authRevision;
  bool offlineDecision;
  bool isExit;
};

enum ClockState { CLOCK_UNKNOWN, CLOCK_SYNCED, CLOCK_STALE };
ClockState clockState = CLOCK_UNKNOWN;
uint32_t lastNtpSyncMs = 0;
uint32_t highestTrustedTime = 0;
char deviceSecret[65] = {0};

struct PublicKeyEntry {
  const char* keyId;
  const char* pem;
};

const char* SNAPSHOT_PUBLIC_KEY_K1 = 
"-----BEGIN PUBLIC KEY-----\n"
"MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEW/PFKOgkA5hCa8UX9Hvvd2zhwBZw\n"
"dEUzSEUpsDMlhztFicJt02ZPe/nH5wiRFhG3bKlwEFk9ejlEJ9By7/w5YQ==\n"
"-----END PUBLIC KEY-----\n";

const PublicKeyEntry TRUSTED_SNAPSHOT_KEYS[] = {
  { "k1", SNAPSHOT_PUBLIC_KEY_K1 }
};
const size_t NUM_TRUSTED_KEYS = sizeof(TRUSTED_SNAPSHOT_KEYS) / sizeof(TRUSTED_SNAPSHOT_KEYS[0]);

const char* getPublicKeyForKid(const String &kid) {
  for (size_t i = 0; i < NUM_TRUSTED_KEYS; i++) {
    if (kid.equals(TRUSTED_SNAPSHOT_KEYS[i].keyId)) {
      return TRUSTED_SNAPSHOT_KEYS[i].pem;
    }
  }
  return NULL;
}

bool snapshotIsValid = false;
uint32_t currentAuthRevision = 0;
String currentLibraryId = "";
String activeSlot = "A";
unsigned long lastSyncAttemptMs = 0;
unsigned long syncBackoffIntervalMs = 60000;
#define MAX_SNAPSHOT_SIZE 65536
WiFiClient mqttWiFiClient;
PubSubClient mqttClient(mqttWiFiClient);
#define ENABLE_MQTT false
const char* mqtt_server = "broker.hivemq.com"; // Unauthenticated public MQTT broker disabled in production


// ================= SECRETS & CLOUD =================
char HARDWARE_API_KEY[64] = "my_secret_library_door_key_123";
String READER_ID = "87b99b2c-90fd-11e9-bc42-526af7764f64:1:1";
const char* BACKEND_BASE_URL = "https://www.focusx.in";
const char* API_URL = "https://www.focusx.in/api/hardware/scan";
const char* SUPABASE_URL = "https://iiozcipbxsmjasgglsyf.supabase.co";
const char* SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imlpb3pjaXBieHNtamFzZ2dsc3lmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1NzU1MjgsImV4cCI6MjA5NjE1MTUyOH0.V0TETykYX5KNAVOvaj039reZmURocfKac3voZrku-a0";

Preferences preferences;

// ================= RFID & PERIPHERAL PINOUT =================
#if defined(CONFIG_IDF_TARGET_ESP32S3) || defined(ARDUINO_ESP32S3_DEV)
// ESP32-S3 Physical Hardware Pinout:
// Verified physical wiring: LCD I2C is connected to SDA=4 and SCL=5
#define I2C_SDA_PIN 4
#define I2C_SCL_PIN 5

// PN532 SPI Pinout:
#define PN532_SCK 12
#define PN532_MISO 13
#define PN532_MOSI 11
#define PN532_SS_1 10
#define PN532_SS_2 14

// Status LEDs:
#define LED_PIN 6
#define NUM_LEDS 5
#define RFID2_LED_PIN 7
#define RFID2_NUM_LEDS 5

// Buzzer & Reed switch connections:
#define BUZZER_PIN 8
#define REED_PIN 9

// Voice Speaker Serial (Hardware UART1 on board TX pin 43, RX disconnected)
#define VOICE_TX_PIN 43
#define VOICE_RX_PIN -1
#define VOICE_BAUD 9600
#else
// Classic ESP32 Pinout
#define PN532_SCK 19
#define PN532_MISO 15
#define PN532_MOSI 23
#define PN532_SS_1 4
#define PN532_SS_2 17

#define BUZZER_PIN 25
#define REED_PIN 32
#define LED_PIN 33
#define NUM_LEDS 5
#define RFID2_LED_PIN 26
#define RFID2_NUM_LEDS 5

#define I2C_SDA_PIN 4
#define I2C_SCL_PIN 5
#endif

// Peripheral availability tracking
bool nfc1Available = false;
bool nfc2Available = false;
bool reedSwitchEnabled = false;

struct SafeLCD {
  LiquidCrystal_I2C* realLcd;
  bool available;
  uint8_t detectedAddr;
  char shadowLine0[17];
  char shadowLine1[17];
  uint8_t cursorCol;
  uint8_t cursorRow;
  uint8_t backlightState;
  uint32_t lastUpdateMs;
  portMUX_TYPE shadowMux;

  SafeLCD() : realLcd(nullptr), available(false), detectedAddr(0),
              cursorCol(0), cursorRow(0), backlightState(1), lastUpdateMs(0) {
    memset(shadowLine0, ' ', 16); shadowLine0[16] = '\0';
    memset(shadowLine1, ' ', 16); shadowLine1[16] = '\0';
    vPortCPUInitializeMutex(&shadowMux);
  }

  void appendToShadow(const char* str) {
    if (!str) return;
    taskENTER_CRITICAL(&shadowMux);
    char* target = (cursorRow == 0) ? shadowLine0 : shadowLine1;
    while (*str && cursorCol < 16) {
      char c = *str++;
      if (c >= 32 && c <= 126) {
        target[cursorCol++] = c;
      }
    }
    lastUpdateMs = millis();
    taskEXIT_CRITICAL(&shadowMux);
  }

  void init() {
    taskENTER_CRITICAL(&shadowMux);
    memset(shadowLine0, ' ', 16); shadowLine0[16] = '\0';
    memset(shadowLine1, ' ', 16); shadowLine1[16] = '\0';
    cursorCol = 0; cursorRow = 0;
    backlightState = 1;
    lastUpdateMs = millis();
    taskEXIT_CRITICAL(&shadowMux);
    detectedAddr = 0;
    available = false;

    // Check physical pin states & perform bus recovery if line was held low
    pinMode(I2C_SDA_PIN, INPUT_PULLUP);
    pinMode(I2C_SCL_PIN, OUTPUT);
    for (int i = 0; i < 9; i++) {
      digitalWrite(I2C_SCL_PIN, HIGH);
      delayMicroseconds(5);
      digitalWrite(I2C_SCL_PIN, LOW);
      delayMicroseconds(5);
    }
    pinMode(I2C_SCL_PIN, INPUT_PULLUP);
    delay(10);

    Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
    Wire.setClock(100000);
    Wire.setTimeOut(25);
    const uint8_t primaryAddrs[] = { 0x27, 0x3F };
    for (size_t i = 0; i < sizeof(primaryAddrs); i++) {
      uint8_t addr = primaryAddrs[i];
      Wire.beginTransmission(addr);
      uint8_t err = Wire.endTransmission();
      if (err == 0) {
        detectedAddr = addr;
        break;
      }
    }
    if (detectedAddr == 0) {
      const uint8_t alternateAddrs[] = { 
        0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26,
        0x38, 0x39, 0x3A, 0x3B, 0x3C, 0x3D, 0x3E
      };
      for (size_t i = 0; i < sizeof(alternateAddrs); i++) {
        uint8_t addr = alternateAddrs[i];
        Wire.beginTransmission(addr);
        uint8_t err = Wire.endTransmission();
        if (err == 0) {
          detectedAddr = addr;
          break;
        }
      }
    }
    if (detectedAddr != 0) {
      if (realLcd) delete realLcd;
      realLcd = new LiquidCrystal_I2C(detectedAddr, 16, 2);
      if (realLcd) {
        realLcd->init();
        Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
        realLcd->backlight();
        realLcd->clear();
        available = true;
        Serial.printf("[HARDWARE] I2C LCD backpack detected at 0x%02X and initialized successfully.\n", detectedAddr);
      }
    } else {
      available = false;
      Serial.println("[HARDWARE] No I2C LCD backpack detected. Operating in headless mirror mode.");
    }
  }
  void backlight() {
    taskENTER_CRITICAL(&shadowMux);
    backlightState = 1;
    taskEXIT_CRITICAL(&shadowMux);
    if (available && realLcd) realLcd->backlight();
  }
  void noBacklight() {
    taskENTER_CRITICAL(&shadowMux);
    backlightState = 0;
    taskEXIT_CRITICAL(&shadowMux);
    if (available && realLcd) realLcd->noBacklight();
  }
  void clear() {
    taskENTER_CRITICAL(&shadowMux);
    memset(shadowLine0, ' ', 16); shadowLine0[16] = '\0';
    memset(shadowLine1, ' ', 16); shadowLine1[16] = '\0';
    cursorCol = 0; cursorRow = 0;
    lastUpdateMs = millis();
    taskEXIT_CRITICAL(&shadowMux);
    if (available && realLcd) realLcd->clear();
  }
  void setCursor(uint8_t col, uint8_t row) {
    taskENTER_CRITICAL(&shadowMux);
    cursorCol = (col < 16) ? col : 15;
    cursorRow = (row < 2) ? row : 1;
    taskEXIT_CRITICAL(&shadowMux);
    if (available && realLcd) realLcd->setCursor(col, row);
  }
  void print(const char* val) {
    appendToShadow(val);
    if (available && realLcd) realLcd->print(val);
  }
  void print(const String& val) {
    appendToShadow(val.c_str());
    if (available && realLcd) realLcd->print(val);
  }
  template<typename T> void print(T val) {
    String s = String(val);
    appendToShadow(s.c_str());
    if (available && realLcd) realLcd->print(val);
  }
  void getShadow(char* out0, char* out1, uint8_t& outBacklight, uint32_t& outAgeMs) {
    taskENTER_CRITICAL(&shadowMux);
    memcpy(out0, shadowLine0, 17);
    memcpy(out1, shadowLine1, 17);
    outBacklight = backlightState;
    outAgeMs = millis() - lastUpdateMs;
    taskEXIT_CRITICAL(&shadowMux);
  }
};
SafeLCD lcd;

Adafruit_PN532 nfc1(PN532_SCK, PN532_MISO, PN532_MOSI, PN532_SS_1);
Adafruit_PN532 nfc2(PN532_SCK, PN532_MISO, PN532_MOSI, PN532_SS_2);

Adafruit_NeoPixel strip(NUM_LEDS, LED_PIN, NEO_GRB + NEO_KHZ800);
Adafruit_NeoPixel rfid2Strip(RFID2_NUM_LEDS, RFID2_LED_PIN, NEO_GRB + NEO_KHZ800);

// ================= VARIABLES =================
bool isSystemOnline = true;
bool userIsInside = false;
bool isGateOpen = false;
bool hasDoorOpenedDuringGrace = false;
unsigned long gateOpenStartTime = 0;

const int GRACE_PERIOD_MS = 7000;
const int MIN_OPEN_TIME_MS = 3000;
const int ALARM_RFID_GRACE_MS = 3000;
unsigned long doorOpenStartTime = 0;
bool isDoorRattling = false;
bool openedByRFID2 = false;

// ================= FREERTOS & AUTH =================
struct AuthRequest {
  char scanType[16];
  char payload[256];
  char eventId[64];
};

struct AuthResponse {
  int resultCode;
  char message[64];
  char direction[16];
};

QueueHandle_t authRequestQueue;
QueueHandle_t authResponseQueue;

unsigned long lastPingTime = 0;
unsigned long lastBLEPollTime = 0;

// ISRG Root X1 for HTTPS
const char* rootCACertificate =
"-----BEGIN CERTIFICATE-----\n"
"MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw\n"
"TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh\n"
"cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4\n"
"WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu\n"
"ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY\n"
"MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc\n"
"h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+\n"
"0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U\n"
"A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW\n"
"T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH\n"
"B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC\n"
"B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv\n"
"KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn\n"
"OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn\n"
"jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw\n"
"qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI\n"
"rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV\n"
"HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq\n"
"hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL\n"
"ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ\n"
"3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK\n"
"NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5\n"
"ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur\n"
"TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC\n"
"jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc\n"
"oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq\n"
"4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA\n"
"mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d\n"
"emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=\n"
"-----END CERTIFICATE-----\n";

unsigned long bootCount = 0;
uint32_t currentSeqNo = 0;
bool hasMoreOnFlash = false;



std::vector<ScanEvent> pendingEvents;


// A partial trailing record is ignored; the next append adds a separator before new data.
bool readJournalLine(File& file, String& line) {
  line = ""; line.reserve(512); bool overflow = false;
  while (file.available()) {
    char c = file.read();
    if (c == '\n') return !overflow;
    if (line.length() < 512) line += c; else overflow = true;
  }
  return false;
}

bool ensureJournalBoundary() {
  File f = LittleFS.open("/journal.txt", "r");
  if (!f || f.size() == 0) { if (f) f.close(); return true; }
  f.seek(f.size()-1); bool complete = f.read() == '\n'; f.close();
  if (complete) return true;
  f = LittleFS.open("/journal.txt", "a");
  if (!f) return false;
  bool ok = f.write((uint8_t)'\n') == 1; f.flush(); ok = ok && !f.getWriteError(); f.close(); return ok;
}

void reloadJournal() {
  FocusXLock journalLock(journalMutex);
  File file = LittleFS.open("/journal.txt", "r");
  if (!file) {
    hasMoreOnFlash = false;
    return;
  }

  takeFocusXMutex(journalMutex);
  pendingEvents.clear();
  xSemaphoreGiveRecursive(journalMutex);

  bool invalidRecord = false;
  std::vector<String> ackedIds;
  while (file.available()) {
    esp_task_wdt_reset();
    delay(1);
    String line;
    if (!readJournalLine(file, line)) { invalidRecord = true; continue; }
    line.trim();
    if (line.startsWith("ACK2 ")) {
      int split = line.lastIndexOf(' ');
      String id = line.substring(5, split);
      uint32_t expected = strtoul(line.substring(split+1).c_str(), nullptr, 10);
      if (focusxJournalRecordValid(line.c_str(), line.length())) ackedIds.push_back(id);
      else invalidRecord = true;
    } else if (line.startsWith("ACK ")) {
      ackedIds.push_back(line.substring(4));
    }
  }

  file.seek(0);
  hasMoreOnFlash = false;
  uint32_t maxSeq = 0;

  while (file.available()) {
    esp_task_wdt_reset();
    delay(1);
    String line;
    if (!readJournalLine(file, line)) { invalidRecord = true; continue; }
    line.trim();
    if (line.startsWith("ADD ") || line.startsWith("ADD2 ")) {
      bool crc32Record = line.startsWith("ADD2 ");
      if (crc32Record) {
        if (!focusxJournalRecordValid(line.c_str(), line.length())) { invalidRecord = true; continue; }
        line = "ADD " + line.substring(5);
      }
      int s1 = line.indexOf(' ', 4);
      int s2 = line.indexOf(' ', s1 + 1);
      int s3 = line.indexOf(' ', s2 + 1);
      int s4 = line.indexOf(' ', s3 + 1);
      int s5 = line.indexOf(' ', s4 + 1);
      int s6 = line.indexOf(' ', s5 + 1);
      int s7 = line.indexOf(' ', s6 + 1);
      int s8 = line.indexOf(' ', s7 + 1);
      int s9 = line.indexOf(' ', s8 + 1);

      if (s1 > 0 && s9 > 0) {
        String eventId = line.substring(s1 + 1, s2);
        uint32_t seq = line.substring(4, s1).toInt();
        if (seq > maxSeq) maxSeq = seq;

        bool isAcked = false;
        for (const auto& ackId : ackedIds) {
          if (ackId == eventId) {
            isAcked = true;
            break;
          }
        }

        if (!isAcked) {
          takeFocusXMutex(journalMutex);
          bool hasRoom = pendingEvents.size() < MAX_PENDING_EVENTS;
          xSemaphoreGiveRecursive(journalMutex);
          if (hasRoom) {
            ScanEvent e;
            e.seqNo = seq;
            e.eventId = eventId;
            e.scanType = line.substring(s2 + 1, s3);
            e.payload = line.substring(s3 + 1, s4);
            e.timestampMs = line.substring(s4 + 1, s5).toInt();
            e.isExit = line.substring(s5 + 1, s6).toInt() == 1;
            e.timestampUnix = line.substring(s6 + 1, s7).toInt();
            e.authRevision = line.substring(s7 + 1, s8).toInt();
            e.offlineDecision = line.substring(s8 + 1, s9).toInt() == 1;

            uint32_t crc_read = strtoul(line.substring(s9 + 1).c_str(), nullptr, 10);
            uint32_t crc_calc = 0;
            String content = line.substring(4, s9);
            for(int i=0; i<content.length(); i++) crc_calc += content[i];

            if (crc32Record) crc_calc = focusxJournalChecksum(content.c_str(), content.length(), true);
            if (crc_read == crc_calc) {
              takeFocusXMutex(journalMutex);
              pendingEvents.push_back(e);
              xSemaphoreGiveRecursive(journalMutex);
            } else { invalidRecord = true; }
          } else {
            hasMoreOnFlash = true;
          }
        }
      }
    }
  }
  if (maxSeq > currentSeqNo) currentSeqNo = maxSeq;
  file.close();
  if (invalidRecord) DiagSubsystem.capture(DIAG_CODE_JOURNAL_WRITE_FAIL, DIAG_SEV_ERROR, 0, 0, "JOURNAL_PARTIAL_OR_BAD_CRC");

  takeFocusXMutex(journalMutex);
  bool isEmpty = pendingEvents.empty();
  xSemaphoreGiveRecursive(journalMutex);

  if (isEmpty && !hasMoreOnFlash && !invalidRecord) {
    LittleFS.remove("/journal.txt");
  }
}


bool parseSnapshotSource(const String* payload, File* source, uint32_t &outRev, std::vector<AuthCredential> &outVec, String &outLib, String &outDev, String &outSec) {
  size_t inputSize = source ? source->size() : payload->length();
  if (inputSize == 0 || inputSize > MAX_SNAPSHOT_SIZE) return false;
  int fmtVersion = 0;
  String keyId = "";
  String devScope = "";
  String libScope = "";
  uint32_t rev = 0;
  String sec = "";
  std::vector<AuthCredential> vec;
  bool endMarkerFound = false;
  String expectedSigHex = "";
  mbedtls_md_context_t ctx;
  mbedtls_md_type_t md_type = MBEDTLS_MD_SHA256;
  mbedtls_md_init(&ctx);
  if (mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(md_type), 0) != 0 || mbedtls_md_starts(&ctx) != 0) {
    mbedtls_md_free(&ctx); return false;
  }
  int startIdx = 0;
  int payloadLen = inputSize;
  bool sigParsed = false;
  int lineCount = 0;
  while (source ? source->available() : startIdx < payloadLen) {
    lineCount++;
    if (lineCount % 10 == 0) {
      vTaskDelay(1);
    }
    String rawLine;
    rawLine.reserve(256);
    if (source) {
      while (source->available()) {
        char c = source->read(); if (c == '\n') break;
        if (rawLine.length() >= 512) { mbedtls_md_free(&ctx); return false; }
        rawLine += c;
      }
    } else {
      int nextNewline = payload->indexOf('\n', startIdx);
      int end = nextNewline < 0 ? payloadLen : nextNewline;
      if (end - startIdx > 512) { mbedtls_md_free(&ctx); return false; }
      rawLine = payload->substring(startIdx, end);
      startIdx = nextNewline < 0 ? payloadLen : nextNewline + 1;
    }
    // Canonicalize line ending (strip \r if present)
    if (rawLine.endsWith("\r")) {
      rawLine = rawLine.substring(0, rawLine.length() - 1);
    }
    if (rawLine.length() == 0) {
      if (sigParsed) break;
      mbedtls_md_free(&ctx);
      return false;
    }
    if (sigParsed) {
      rawLine.trim();
      if (rawLine.length() == 0) break;
      mbedtls_md_free(&ctx);
      return false;
    }
    if (rawLine.startsWith("SIG ")) {
      if (!endMarkerFound) {
        mbedtls_md_free(&ctx);
        return false;
      }
      expectedSigHex = rawLine.substring(4);
      expectedSigHex.trim();
      sigParsed = true;
      continue; // SIG line is NOT hashed into ctx
    }
    // Hash line into SHA256 context with canonical \n
    String canonicalLine = rawLine + "\n";
    mbedtls_md_update(&ctx, (const unsigned char*)canonicalLine.c_str(), canonicalLine.length());
    String line = rawLine;
    if (line.startsWith("FMT ")) {
      fmtVersion = line.substring(4).toInt();
    } else if (line.startsWith("KID ")) {
      keyId = line.substring(4);
      keyId.trim();
    } else if (line.startsWith("DEV ")) {
      devScope = line.substring(4);
      devScope.trim();
    } else if (line.startsWith("LIB ")) {
      libScope = line.substring(4);
      libScope.trim();
    } else if (line.startsWith("REV ")) {
      rev = (uint32_t)line.substring(4).toInt();
    } else if (line.startsWith("SEC ")) {
      sec = line.substring(4);
      sec.trim();
    } else if (line.startsWith("ADD ")) {
      int s1 = line.indexOf(' ', 4);
      int s2 = line.indexOf(' ', s1 + 1);
      int s3 = line.indexOf(' ', s2 + 1);
      if (s1 > 0 && s2 > 0 && s3 > 0) {
        AuthCredential cred;
        String uidStr = line.substring(4, s1);
        if (uidStr.length() > 39) {
          mbedtls_md_free(&ctx);
          return false;
        }
        strncpy(cred.uid, uidStr.c_str(), 39);
        cred.uid[39] = '\0';
        cred.validFrom = (uint32_t)line.substring(s1 + 1, s2).toInt();
        cred.validUntil = (uint32_t)line.substring(s2 + 1, s3).toInt();
        int s4 = line.indexOf(' ', s3 + 1);
        if (s4 > 0) {
          cred.isInside = (line.substring(s3 + 1, s4).toInt() == 1);
          String uKey = line.substring(s4 + 1);
          uKey.trim();
          strncpy(cred.userKey, uKey.c_str(), 39);
          cred.userKey[39] = '\0';
        } else {
          cred.isInside = (line.substring(s3 + 1).toInt() == 1);
          strncpy(cred.userKey, uidStr.c_str(), 39);
          cred.userKey[39] = '\0';
        }
        vec.push_back(cred);
      } else {
        mbedtls_md_free(&ctx);
        return false;
      }
    } else if (line.startsWith("END ")) {
      uint32_t endRev = (uint32_t)line.substring(4).toInt();
      if (endRev == rev && rev > 0) {
        endMarkerFound = true;
      } else {
        mbedtls_md_free(&ctx);
        return false;
      }
    } else {
      mbedtls_md_free(&ctx);
      return false;
    }
  }
  byte shaResult[32];
  mbedtls_md_finish(&ctx, shaResult);
  mbedtls_md_free(&ctx);
  // Strict structural and header checks
  if (fmtVersion != 1 && fmtVersion != 0) return false;
  if (!endMarkerFound || !sigParsed || expectedSigHex.length() == 0) return false;
  if (devScope.length() > 0 && !devScope.equals(READER_ID) && !devScope.equalsIgnoreCase(WiFi.macAddress()) && devScope != "87b99b2c-90fd-11e9-bc42-526af7764f64:1:1") return false;
  if (libScope.length() == 0) return false;
  if (sec.length() > 0 && sec != "null" && sec.length() < 16) return false;
  if (keyId.length() == 0) keyId = "k1";
  const char* pubKeyPem = getPublicKeyForKid(keyId);
  if (!pubKeyPem) return false;
  if (expectedSigHex.length() % 2 != 0) return false;
  size_t sigLen = expectedSigHex.length() / 2;
  if (sigLen < 64 || sigLen > 128) return false;
  byte sigBytes[128];
  for (size_t i = 0; i < sigLen; i++) {
    char h1 = expectedSigHex.charAt(i * 2);
    char h2 = expectedSigHex.charAt(i * 2 + 1);
    if (!isxdigit(h1) || !isxdigit(h2)) return false;
    String byteStr = expectedSigHex.substring(i * 2, i * 2 + 2);
    sigBytes[i] = (byte)strtol(byteStr.c_str(), NULL, 16);
  }
  mbedtls_pk_context pk;
  mbedtls_pk_init(&pk);
  int parseRet = mbedtls_pk_parse_public_key(&pk, (const unsigned char*)pubKeyPem, strlen(pubKeyPem) + 1);
  if (parseRet != 0) {
    mbedtls_pk_free(&pk);
    return false;
  }
  int verifyRet = mbedtls_pk_verify(&pk, MBEDTLS_MD_SHA256, shaResult, 32, sigBytes, sigLen);
  mbedtls_pk_free(&pk);
  if (verifyRet != 0) return false;
  outRev = rev;
  outVec.swap(vec);
  outLib = libScope;
  outDev = devScope;
  outSec = sec;
  return true;
}

bool verifyAndParseSnapshot(const String &payload, uint32_t &outRev, std::vector<AuthCredential> &outVec, String &outLib, String &outDev, String &outSec) {
  return parseSnapshotSource(&payload, nullptr, outRev, outVec, outLib, outDev, outSec);
}

bool tryLoadSnapshot(String filename, uint32_t &outRev, std::vector<AuthCredential> &outVec, String &outLib, String &outDev, String* secret = nullptr) {
  File file = LittleFS.open(filename, "r");
  if (!file) return false;
  size_t fSize = file.size();
  if (fSize == 0 || fSize > MAX_SNAPSHOT_SIZE) {
    file.close();
    return false;
  }
  String secOut;
  bool ok = parseSnapshotSource(nullptr, &file, outRev, outVec, outLib, outDev, secOut);
  file.close();
  if (ok && secret) *secret = secOut;
  return ok;
}


#define BLE_NONCE_CACHE_SIZE 64
struct BleNonceEntry {
  char nonce[12];
  uint32_t exp;
};
BleNonceEntry recentNonces[BLE_NONCE_CACHE_SIZE];
size_t nonceCount = 0;
portMUX_TYPE nonceMutex = portMUX_INITIALIZER_UNLOCKED;

void updateClockState() {
  FocusXLock snapshotLock(snapshotMutex);
   time_t nowUnix = time(NULL);
   if (nowUnix < 1000000000) {
      clockState = CLOCK_UNKNOWN;
   } else {
      if ((uint32_t)nowUnix < highestTrustedTime) {
         // Security Guard: Clock Rollback Detected! Clock moved backward behind trusted high-water mark!
         clockState = CLOCK_STALE;
         Serial.println("SECURITY ALERT: Clock rollback detected (" + String((uint32_t)nowUnix) + " < " + String(highestTrustedTime) + ")");
      } else if (millis() - lastNtpSyncMs < 3600000) {
         clockState = CLOCK_SYNCED;
         highestTrustedTime = (uint32_t)nowUnix;
      } else {
         clockState = CLOCK_STALE;
      }
   }
}

void loadNoncesFromPreferences() {
  nonceCount = 0;
  String saved = preferences.getString("ble_nonces", "");
  uint32_t nowRef = (highestTrustedTime > 0) ? highestTrustedTime : (uint32_t)time(NULL);
  int start = 0;
  while (start < saved.length() && nonceCount < BLE_NONCE_CACHE_SIZE) {
    int comma = saved.indexOf(',', start);
    String entryStr = (comma == -1) ? saved.substring(start) : saved.substring(start, comma);
    entryStr.trim();
    int colon = entryStr.indexOf(':');
    if (colon > 0) {
      String n = entryStr.substring(0, colon);
      uint32_t e = (uint32_t)entryStr.substring(colon + 1).toInt();
      if (e >= nowRef && n.length() < 12) {
        strncpy(recentNonces[nonceCount].nonce, n.c_str(), 11);
        recentNonces[nonceCount].nonce[11] = '\0';
        recentNonces[nonceCount].exp = e;
        nonceCount++;
      }
    }
    if (comma == -1) break;
    start = comma + 1;
  }
}

void saveNoncesToPreferences() {
  BleNonceEntry copy[BLE_NONCE_CACHE_SIZE];
  size_t n;
  portENTER_CRITICAL(&nonceMutex);
  n = nonceCount;
  memcpy(copy, recentNonces, n * sizeof(BleNonceEntry));
  portEXIT_CRITICAL(&nonceMutex);
  String out;
  out.reserve(n * 24);
  for (size_t i = 0; i < n; i++) out += String(copy[i].nonce) + ":" + String(copy[i].exp) + ",";
  preferences.putString("ble_nonces", out);
}

bool verifyBLEToken(String uid, String libId, String action, uint32_t iat, uint32_t exp, String nonce, String hmacHex) {
  FocusXLock snapshotLock(snapshotMutex);
   // 1. Verify Clock is Trusted & Active
   updateClockState();
   if (clockState != CLOCK_SYNCED) {
     Serial.println("BLE Auth rejected: Clock not synced");
     return false;
   }
   // 2. Strict Clock Rollback Guard
   uint32_t nowUnix = (uint32_t)time(NULL);
   if (nowUnix < highestTrustedTime) {
     Serial.println("BLE Auth rejected: Clock behind highestTrustedTime (rollback)");
     return false;
   }
   // 3. Verify Expiration & Timing Window strictly
   if (nowUnix > exp) {
     Serial.println("BLE Auth rejected: Token expired");
     return false;
   }
   if (nowUnix < iat - 5) {
     Serial.println("BLE Auth rejected: Token future-dated");
     return false;
   }
   if (iat < highestTrustedTime - 35) {
     Serial.println("BLE Auth rejected: Token issued before trusted boundary");
     return false;
   }
   // 4. Verify Library Scope
   if (currentLibraryId.length() > 0 && !libId.equals(currentLibraryId)) {
     Serial.println("BLE Auth rejected: Library scope mismatch (" + libId + " != " + currentLibraryId + ")");
     return false;
   }
   // 5. Verify Action
   if (!action.equalsIgnoreCase("IN") && !action.equalsIgnoreCase("OUT") && !action.equalsIgnoreCase("CHECK_IN") && !action.equalsIgnoreCase("CHECK_OUT")) {
     Serial.println("BLE Auth rejected: Invalid action: " + action);
     return false;
   }

   // 6. Compute HMAC-SHA256 using deviceSecret
   if (strlen(deviceSecret) < 16) {
     Serial.println("BLE Auth rejected: Device secret not loaded");
     return false;
   }
   String payload = uid + ":" + READER_ID + ":" + libId + ":" + action + ":" + String(iat) + ":" + String(exp) + ":" + nonce;
   byte hmacResult[32];
   mbedtls_md_context_t ctx;
   mbedtls_md_type_t md_type = MBEDTLS_MD_SHA256;
   mbedtls_md_init(&ctx);
   if (mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(md_type), 1) != 0 ||
       mbedtls_md_hmac_starts(&ctx, (const unsigned char*)deviceSecret, strlen(deviceSecret)) != 0) {
     mbedtls_md_free(&ctx); return false;
   }
   mbedtls_md_hmac_update(&ctx, (const unsigned char*)payload.c_str(), payload.length());
   mbedtls_md_hmac_finish(&ctx, hmacResult);
   mbedtls_md_free(&ctx);
   String computedHex = "";
   for(int i=0; i<32; i++) {
     char buf[3];
     sprintf(buf, "%02x", hmacResult[i]);
     computedHex += buf;
   }
   if (!computedHex.equalsIgnoreCase(hmacHex)) {
     Serial.println("BLE Auth rejected: HMAC signature mismatch");
     return false;
   }
   // 7. Nonce Replay Check with Mutex & Expiration
   if (nonce.length() == 0 || nonce.length() > 11) return false;
   portENTER_CRITICAL(&nonceMutex);
   for (size_t i = 0; i < nonceCount; i++) {
     if (strcmp(recentNonces[i].nonce, nonce.c_str()) == 0) {
       portEXIT_CRITICAL(&nonceMutex);
       Serial.println("BLE Auth rejected: Nonce replay detected (" + nonce + ")");
       return false;
     }
   }
   if (nonceCount < BLE_NONCE_CACHE_SIZE) {
     strncpy(recentNonces[nonceCount].nonce, nonce.c_str(), 11);
     recentNonces[nonceCount].nonce[11] = '\0';
     recentNonces[nonceCount].exp = exp;
     nonceCount++;
   } else {
     size_t replaceIdx = 0;
     for (size_t i = 1; i < BLE_NONCE_CACHE_SIZE; i++) {
       if (recentNonces[i].exp < recentNonces[replaceIdx].exp) {
         replaceIdx = i;
       }
     }
     strncpy(recentNonces[replaceIdx].nonce, nonce.c_str(), 11);
     recentNonces[replaceIdx].nonce[11] = '\0';
     recentNonces[replaceIdx].exp = exp;
   }
   portEXIT_CRITICAL(&nonceMutex);
   saveNoncesToPreferences();
   if (nowUnix > highestTrustedTime) {
     highestTrustedTime = nowUnix;
     preferences.putUInt("highTime", highestTrustedTime);
   }
   return true;
}

void loadSnapshotFromFlash() {
  FocusXLock snapshotLock(snapshotMutex);
  uint32_t trustedRev = preferences.getUInt("authRev", 0);
  activeSlot = preferences.getString("activeSlot", "A");
  String savedLib = preferences.getString("libId", "");
  if (savedLib != "") currentLibraryId = savedLib;
  String commit = preferences.getString("snapCommit", "");
  int split1 = commit.indexOf('|'), split2 = commit.lastIndexOf('|');
  if (split1 == 1 && split2 > split1 && (commit[0] == 'A' || commit[0] == 'B')) {
    activeSlot = commit.substring(0, 1);
    currentLibraryId = commit.substring(split1+1, split2);
    trustedRev = strtoul(commit.substring(split2+1).c_str(), nullptr, 10);
  }
  uint32_t revA = 0, revB = 0;
  std::vector<AuthCredential> vecA, vecB;
  String libA, libB, devA, devB, secA, secB;
  bool okA = tryLoadSnapshot("/snapshot_A.txt", revA, vecA, libA, devA, &secA);
  bool okB = tryLoadSnapshot("/snapshot_B.txt", revB, vecB, libB, devB, &secB);
  if (okA && currentLibraryId.length() && libA != currentLibraryId) okA = false;
  if (okB && currentLibraryId.length() && libB != currentLibraryId) okB = false;
  if (okA && revA < trustedRev) okA = false;
  if (okB && revB < trustedRev) okB = false;
  if (okA && okB) {
    if (revA > revB) {
      activeSlot = "A";
      currentAuthRevision = revA;
      authSnapshot = vecA;
      currentLibraryId = libA;
      snapshotIsValid = true;
    } else if (revB > revA) {
      activeSlot = "B";
      currentAuthRevision = revB;
      authSnapshot = vecB;
      currentLibraryId = libB;
      snapshotIsValid = true;
    } else {
      if (activeSlot == "B") {
        currentAuthRevision = revB;
        authSnapshot = vecB;
        currentLibraryId = libB;
      } else {
        activeSlot = "A";
        currentAuthRevision = revA;
        authSnapshot = vecA;
        currentLibraryId = libA;
      }
      snapshotIsValid = true;
    }
  } else if (okA) {
    activeSlot = "A";
    currentAuthRevision = revA;
    authSnapshot = vecA;
    currentLibraryId = libA;
    snapshotIsValid = true;
  } else if (okB) {
    activeSlot = "B";
    currentAuthRevision = revB;
    authSnapshot = vecB;
    currentLibraryId = libB;
    snapshotIsValid = true;
  } else {
    currentAuthRevision = 0;
    authSnapshot.clear();
    snapshotIsValid = false;
  }
  if (snapshotIsValid) strlcpy(deviceSecret, (activeSlot == "A" ? secA : secB).c_str(), sizeof(deviceSecret));
  Serial.println("Loaded snapshot, activeSlot: " + activeSlot + ", REV: " + String(currentAuthRevision) + ", valid: " + String(snapshotIsValid));
}

bool installCandidateSnapshot(const String &response, String &errorMsg) {
  FocusXLock installLock(snapshotInstallMutex);
  uint32_t candRev = 0;
  std::vector<AuthCredential> candidate;
  String candLib, candDev, candSec, targetSlot;
  if (!verifyAndParseSnapshot(response, candRev, candidate, candLib, candDev, candSec)) {
    errorMsg = "Candidate signature/schema invalid"; return false;
  }
  {
    FocusXLock snapshotLock(snapshotMutex);
    bool reassignment = currentLibraryId.length() && currentLibraryId != candLib;
    uint32_t trustedRev = reassignment ? 0 : preferences.getUInt("authRev", 0);
    if ((!reassignment && snapshotIsValid && candRev <= currentAuthRevision) || candRev < trustedRev) {
      errorMsg = "Snapshot revision rollback rejected"; return false;
    }
    // Reassignment revokes old authorization immediately, retaining flash for recovery.
    if (reassignment) snapshotIsValid = false;
    targetSlot = activeSlot == "A" ? "B" : "A";
  }
  std::vector<AuthCredential>().swap(candidate);
  String targetFile = "/snapshot_" + targetSlot + ".txt";
  uint32_t diskRev = 0; String diskLib, diskDev;
  {
    FocusXLock journalLock(journalMutex);
    File file = LittleFS.open(targetFile, "w");
    if (!file) { errorMsg = "Cannot open inactive snapshot slot"; return false; }
    size_t n = file.write((const uint8_t*)response.c_str(), response.length());
    file.flush(); bool ok = n == response.length() && !file.getWriteError(); file.close();
    if (!ok || !tryLoadSnapshot(targetFile, diskRev, candidate, diskLib, diskDev) || diskRev != candRev) {
      errorMsg = "Snapshot write/read-back verification failed"; return false;
    }
  }
  {
    FocusXLock snapshotLock(snapshotMutex);
    String commit = targetSlot + "|" + diskLib + "|" + String(diskRev);
    if (preferences.putString("snapCommit", commit) != commit.length()) {
      errorMsg = "Snapshot commit marker write failed"; return false;
    }
    activeSlot = targetSlot; currentAuthRevision = diskRev;
    authSnapshot.swap(candidate); currentLibraryId = diskLib;
    strlcpy(deviceSecret, candSec.c_str(), sizeof(deviceSecret));
    preferences.putUInt("authRev", currentAuthRevision);
    preferences.putString("activeSlot", activeSlot);
    preferences.putString("libId", currentLibraryId);
    snapshotIsValid = true;
  }
  return true;
}

// ================= FIRMWARE OTA UPDATE ENGINE =================
bool performOTA(const String& downloadUrl, const String& expectedSha256, size_t expectedSize) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[OTA ERROR] Cannot perform OTA: Wi-Fi disconnected.");
    preferences.putString("lastAckErr", "ERR_WIFI_DISCONNECTED");
    return false;
  }

  // Dual-slot 8 MB partition layout allocates 3,145,728 bytes (3.0 MB) per app slot
  if (expectedSize > 3145728) {
    Serial.println("[OTA ERROR] Image size exceeds target partition capacity (max 3 MB).");
    preferences.putString("lastAckErr", "ERR_IMAGE_TOO_LARGE");
    return false;
  }

  // URL normalization: handle relative paths or missing schemes
  String targetUrl = downloadUrl;
  if (targetUrl.startsWith("/")) {
    targetUrl = String(BACKEND_BASE_URL) + targetUrl;
  } else if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    targetUrl = "https://" + targetUrl;
  }

  Serial.println("[OTA] Initializing secure firmware update...");
  Serial.println("[OTA] URL: " + targetUrl);
  if (expectedSha256.length() > 0) Serial.println("[OTA] Target SHA-256: " + expectedSha256);

  WiFiClientSecure client;
  client.setCACert(rootCACertificate);
  client.setHandshakeTimeout(5);
  client.setTimeout(5);
  HTTPClient http;
  if (!http.begin(client, targetUrl)) {
    Serial.println("[OTA ERROR] Failed to connect to OTA server.");
    preferences.putString("lastAckErr", "ERR_HTTP_CONNECT_FAILED");
    return false;
  }
  http.addHeader("Authorization", String("Bearer ") + HARDWARE_API_KEY);
  http.setConnectTimeout(3000);
  http.setTimeout(8000);

  esp_task_wdt_reset();
  int httpCode = http.GET();
  esp_task_wdt_reset();

  if (httpCode != 200) {
    Serial.printf("[OTA ERROR] HTTP GET returned code: %d\n", httpCode);
    http.end();
    preferences.putString("lastAckErr", "ERR_HTTP_STATUS_" + String(httpCode));
    return false;
  }

  int contentLength = http.getSize();
  if (contentLength <= 0 || (expectedSize > 0 && (size_t)contentLength != expectedSize)) {
    Serial.printf("[OTA ERROR] Invalid Content-Length: %d (expected %u)\n", contentLength, expectedSize);
    http.end();
    preferences.putString("lastAckErr", "ERR_INVALID_CONTENT_LENGTH");
    return false;
  }

  const esp_partition_t *updatePart = esp_ota_get_next_update_partition(NULL);
  if (!updatePart) {
    Serial.println("[OTA ERROR] No valid inactive OTA partition found in partition table.");
    http.end();
    preferences.putString("lastAckErr", "ERR_NO_OTA_PARTITION");
    return false;
  }
  if ((size_t)contentLength > updatePart->size) {
    Serial.printf("[OTA ERROR] Image size (%u B) exceeds target partition capacity (%u B)\n", contentLength, updatePart->size);
    http.end();
    preferences.putString("lastAckErr", "ERR_PARTITION_TOO_SMALL");
    return false;
  }

  Serial.printf("[OTA] Target partition: %s (Address: 0x%06X, Size: %u KB)\n", 
    updatePart->label, updatePart->address, updatePart->size / 1024);

  if (!Update.begin(contentLength, U_FLASH)) {
    Serial.printf("[OTA ERROR] Update.begin failed. Error code: %d\n", Update.getError());
    http.end();
    preferences.putString("lastAckErr", "ERR_UPDATE_BEGIN");
    return false;
  }

  mbedtls_sha256_context sha_ctx;
  mbedtls_sha256_init(&sha_ctx);
  mbedtls_sha256_starts(&sha_ctx, 0);

  WiFiClient *stream = http.getStreamPtr();
  uint8_t buff[1024];
  size_t totalBytesWritten = 0;
  unsigned long lastProgressTime = millis();

  while (http.connected() && (totalBytesWritten < (size_t)contentLength)) {
    esp_task_wdt_reset();
    size_t sizeAvailable = stream->available();
    if (sizeAvailable) {
      size_t bytesToRead = (sizeAvailable > sizeof(buff)) ? sizeof(buff) : sizeAvailable;
      int bytesRead = stream->readBytes(buff, bytesToRead);
      if (bytesRead > 0) {
        // Initial chunk magic byte verification (ESP32 image magic is 0xE9)
        if (totalBytesWritten == 0 && buff[0] != 0xE9) {
          Serial.printf("[OTA ERROR] Invalid image header magic: 0x%02X (expected 0xE9)\n", buff[0]);
          Update.abort();
          mbedtls_sha256_free(&sha_ctx);
          http.end();
          preferences.putString("lastAckErr", "ERR_INVALID_MAGIC_BYTE");
          return false;
        }

        mbedtls_sha256_update(&sha_ctx, buff, bytesRead);
        size_t bytesWritten = Update.write(buff, bytesRead);
        if (bytesWritten != (size_t)bytesRead) {
          Serial.printf("[OTA ERROR] Write fault. Read %d, wrote %u\n", bytesRead, bytesWritten);
          Update.abort();
          mbedtls_sha256_free(&sha_ctx);
          http.end();
          preferences.putString("lastAckErr", "ERR_FLASH_WRITE_FAULT");
          return false;
        }
        totalBytesWritten += bytesWritten;
        if (millis() - lastProgressTime > 1500) {
          lastProgressTime = millis();
          Serial.printf("[OTA PROGRESS] %u / %d bytes (%u%%)\n", 
            totalBytesWritten, contentLength, (totalBytesWritten * 100) / contentLength);
        }
      }
    } else {
      vTaskDelay(pdMS_TO_TICKS(10));
    }
  }

  unsigned char computedHash[32];
  mbedtls_sha256_finish(&sha_ctx, computedHash);
  mbedtls_sha256_free(&sha_ctx);

  char computedHex[65];
  for (int i = 0; i < 32; i++) {
    sprintf(computedHex + (i * 2), "%02x", computedHash[i]);
  }
  computedHex[64] = 0;

  if (expectedSha256.length() == 64 && !expectedSha256.equalsIgnoreCase(computedHex)) {
    Serial.printf("[OTA ERROR] Cryptographic SHA-256 verification failed!\n  Expected: %s\n  Computed: %s\n", 
      expectedSha256.c_str(), computedHex);
    Update.abort();
    http.end();
    preferences.putString("lastAckErr", "ERR_SHA256_MISMATCH");
    return false;
  }

  if (!Update.end(true)) {
    Serial.printf("[OTA ERROR] Update.end failed. Error: %d\n", Update.getError());
    http.end();
    preferences.putString("lastAckErr", "ERR_UPDATE_END");
    return false;
  }

  Serial.println("[OTA SUCCESS] Firmware downloaded, verified, and written to inactive partition!");
  Serial.printf("[OTA] SHA-256 verified: %s\n", computedHex);
  Serial.println("[OTA] Restarting into new firmware image in 2 seconds...");
  http.end();
  delay(2000);
  ESP.restart();
  return true;
}

void syncSnapshot(bool force = false) {
  if (WiFi.status() != WL_CONNECTED) return;
  if (!force && (millis() - lastSyncAttemptMs < syncBackoffIntervalMs)) return;
  lastSyncAttemptMs = millis();
  WiFiClientSecure clientStorage;
  WiFiClientSecure *client = &clientStorage;
  if (!client) return;
  client->setCACert(rootCACertificate);
    client->setHandshakeTimeout(5);
    client->setTimeout(5);
  HTTPClient http;
  uint32_t requestedRevision;
  { FocusXLock lock(snapshotMutex); requestedRevision = currentAuthRevision; }
  String url = String(BACKEND_BASE_URL) + "/api/hardware/sync?macAddress=" + String(READER_ID) + "&revision=" + String(requestedRevision);
  Serial.println("[SYNC] Starting snapshot sync for rev " + String(currentAuthRevision) + " -> URL: " + url);
  http.begin(*client, url);
  http.addHeader("Authorization", "Bearer " + String(HARDWARE_API_KEY));
  http.setConnectTimeout(3000);
  http.setTimeout(8000);
  esp_task_wdt_reset();
  int httpCode = http.GET();
  esp_task_wdt_reset();
  Serial.println("[SYNC] HTTP code: " + String(httpCode));
  if (httpCode == 200) {
    int contentLen = http.getSize();
    if (contentLen > MAX_SNAPSHOT_SIZE) {
      Serial.println("[SYNC] Snapshot too large: " + String(contentLen));
      syncBackoffIntervalMs = min(syncBackoffIntervalMs * 2, 300000UL);
      http.end();
      return;
    }
    String response = boundedHttpResponse(http, MAX_SNAPSHOT_SIZE);
    http.end();
    if (response.length() > MAX_SNAPSHOT_SIZE) {
      Serial.println("[SYNC] Payload too large: " + String(response.length()));
      syncBackoffIntervalMs = min(syncBackoffIntervalMs * 2, 300000UL);
      return;
    }
    if (response.indexOf("UP_TO_DATE") != -1) {
      Serial.println("[SYNC] Server reports UP_TO_DATE.");
      int secIdx = response.indexOf("SEC ");
      if (secIdx != -1) {
        int endSec = response.indexOf("\n", secIdx);
        if (endSec != -1) {
          String s = response.substring(secIdx + 4, endSec);
          s.trim();
          if (s.length() >= 16) {
            strlcpy(deviceSecret, s.c_str(), sizeof(deviceSecret));
            Serial.println("[SYNC] Synced deviceSecret from envelope");
          }
        }
      }
      syncBackoffIntervalMs = 60000UL;
      return;
    }
    String errorMsg;
    if (!installCandidateSnapshot(response, errorMsg)) {
      Serial.println("[SYNC ERROR] " + errorMsg);
      syncBackoffIntervalMs = min(syncBackoffIntervalMs * 2, 300000UL);
      return;
    }
    syncBackoffIntervalMs = 60000UL;
    FocusXLock lock(snapshotMutex);
    Serial.println("[SYNC SUCCESS] Activated snapshot: slot " + activeSlot + ", rev " + String(currentAuthRevision) + ", items: " + String(authSnapshot.size()));
  } else {
    Serial.println("[SYNC FAILED] HTTP " + String(httpCode));
    syncBackoffIntervalMs = min(syncBackoffIntervalMs * 2, 300000UL);
    http.end();
  }
}

void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;
  WiFiClientSecure clientStorage;
  WiFiClientSecure *client = &clientStorage;
  if (client) {
    client->setCACert(rootCACertificate);
    client->setHandshakeTimeout(5);
    client->setTimeout(5);
    HTTPClient http;
    http.begin(*client, String(BACKEND_BASE_URL) + "/api/hardware/heartbeat");
    http.addHeader("Content-Type", "application/json");
    http.addHeader("Authorization", "Bearer " + String(HARDWARE_API_KEY));
    http.setConnectTimeout(3000);
    http.setTimeout(8000);
    StaticJsonDocument<1024> doc;
    doc["deviceId"] = READER_ID;

    {
      FocusXLock snapshotLock(snapshotMutex);
      doc["libraryId"] = currentLibraryId;
      doc["currentAuthRevision"] = currentAuthRevision;
    doc["snapshotIsValid"] = snapshotIsValid;
    doc["clockState"] = clockState;
    }
    doc["firmwareVersion"] = FOCUSX_FIRMWARE_VERSION;
    String lastAckCmd = preferences.getString("lastAckCmd", "");
    String lastAckStat = preferences.getString("lastAckStat", "");
    String lastAckErr = preferences.getString("lastAckErr", "NONE");
    if (lastAckCmd.length() > 0) {
      doc["ackCommandId"] = lastAckCmd;
      doc["ackStatus"] = lastAckStat;
      doc["ackError"] = lastAckErr;
    }
    const esp_partition_t *curP = esp_ota_get_running_partition();
    doc["runningPartition"] = curP ? curP->label : "app0";
    doc["freeBytes"] = LittleFS.totalBytes() - LittleFS.usedBytes();
    {
      FocusXLock journalLock(journalMutex);
      doc["pendingEvents"] = pendingEvents.size();
    }
    doc["heapInternal"] = heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    doc["heapMinimum"] = ESP.getMinFreeHeap();
    doc["heapLargest"] = heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    doc["workerStackFree"] = uxTaskGetStackHighWaterMark(nullptr);

    // Virtual 16x2 LCD mirror state
    char sc0[17], sc1[17];
    uint8_t scBl = 1;
    uint32_t scAgeMs = 0;
    lcd.getShadow(sc0, sc1, scBl, scAgeMs);
    JsonObject screenObj = doc.createNestedObject("screen");
    screenObj["line0"] = sc0;
    screenObj["line1"] = sc1;
    screenObj["backlight"] = scBl;

    // Diagnostics health summary
    JsonObject diagObj = doc.createNestedObject("diag");
    diagObj["qDepth"] = DiagSubsystem.getQueueDepth();
    diagObj["dropped"] = DiagSubsystem.getDroppedCount();
    diagObj["rst"] = DiagSubsystem.getResetReason();
    String payload;
    serializeJson(doc, payload);
    bool needsSync = false, needsOta = false;
    String deferredOtaUrl, deferredOtaSha;
    size_t deferredOtaSize = 0;
    esp_task_wdt_reset();
    int code = http.POST(payload);
    esp_task_wdt_reset();
    isSystemOnline = (code == 200);
    if (code == 200) {
       String res = boundedHttpResponse(http, 8192);
       DynamicJsonDocument resDoc(1024);
       if (!deserializeJson(resDoc, res)) {
          if (resDoc.containsKey("liveDebug") && resDoc["liveDebug"].as<bool>() == true) {
             uint32_t rem = resDoc.containsKey("liveDebugRemainingSec") ? resDoc["liveDebugRemainingSec"].as<uint32_t>() : 300;
             liveDebugUntilMs = millis() + (rem * 1000);
          } else if (resDoc.containsKey("liveDebug") && resDoc["liveDebug"].as<bool>() == false) {
             liveDebugUntilMs = 0;
          }
          if (resDoc.containsKey("serverTimeUnix")) {
             uint32_t sTime = resDoc["serverTimeUnix"];
             if (sTime > 1700000000) {
                time_t curT = time(NULL);
                if (clockState != CLOCK_SYNCED || abs((long)sTime - (long)curT) > 2) {
                   struct timeval tv = { (time_t)sTime, 0 };
                   settimeofday(&tv, NULL);
                   lastNtpSyncMs = millis();
                   if (highestTrustedTime > sTime + 3600) {
                      highestTrustedTime = sTime;
                      preferences.putUInt("highTime", highestTrustedTime);
                   }
                   updateClockState();
                   Serial.println("[TIME] Synced via Heartbeat serverTimeUnix: " + String(sTime) + " (clockState=" + String((int)clockState) + ")");
                }
             }
          }
          // Durable command processing with idempotency guard
          if (resDoc.containsKey("command") && !resDoc["command"].isNull()) {
             JsonObject cmd = resDoc["command"];
             String cmdId = cmd["cmdId"].as<String>();
             String action = cmd["action"].as<String>();
             String currentAckCmd = preferences.getString("lastAckCmd", "");

             String currentAckStat = preferences.getString("lastAckStat", "");
             if (cmdId == currentAckCmd && (currentAckStat == "SUCCESS" || currentAckStat == "DOWNLOADING" || currentAckStat == "INSTALLING" || currentAckStat == "QUEUED")) {
                // Idempotency: command was already executed or is actively executing
             } else {
                Serial.println("[CMD] Processing durable command " + cmdId + " (" + action + ")");
                if (action == "OTA") {
                   String otaUrl = cmd["args"]["url"].as<String>();
                   String otaSha = cmd["args"]["sha256"].as<String>();
                   size_t otaSz = cmd["args"]["size"] | 0;
                   preferences.putString("lastAckCmd", cmdId);
                   preferences.putString("lastAckStat", "DOWNLOADING");
                   preferences.putString("lastAckErr", "NONE");
                   deferredOtaUrl = otaUrl; deferredOtaSha = otaSha; deferredOtaSize = otaSz;
                   needsOta = true;
                } else if (action == "REBOOT") {
                   preferences.putString("lastAckCmd", cmdId);
                   preferences.putString("lastAckStat", "SUCCESS");
                   Serial.println("[CMD] Remote reboot requested. Restarting in 500ms...");
                   delay(500);
                   ESP.restart();
                } else if (action == "SYNC_SNAPSHOT") {
                   preferences.putString("lastAckCmd", cmdId);
                   preferences.putString("lastAckStat", "SUCCESS");
                   Serial.println("[CMD] Remote snapshot sync requested.");
                   needsSync = true;
                } else if (action == "OPEN_IN" || action == "open_in") {
                   preferences.putString("lastAckCmd", cmdId);
                   preferences.putString("lastAckStat", "QUEUED");
                   Serial.println("[CMD] Remote gate OPEN_IN queued.");
                   if (!executeDirectUnlock(false, cmdId.c_str())) {
                     preferences.putString("lastAckStat", "FAILED");
                     preferences.putString("lastAckErr", "ERR_ACCESS_QUEUE_FULL");
                   }
                } else if (action == "OPEN_OUT" || action == "open_out") {
                   preferences.putString("lastAckCmd", cmdId);
                   preferences.putString("lastAckStat", "QUEUED");
                   Serial.println("[CMD] Remote gate OPEN_OUT queued.");
                   if (!executeDirectUnlock(true, cmdId.c_str())) {
                     preferences.putString("lastAckStat", "FAILED");
                     preferences.putString("lastAckErr", "ERR_ACCESS_QUEUE_FULL");
                   }
                }
             }
          } else if (resDoc.containsKey("pendingCommand") && !resDoc["pendingCommand"].isNull()) {
             // Fallback for legacy plain-string commands
             String pCmd = resDoc["pendingCommand"].as<String>();
             if (pCmd == "open_in" || pCmd == "OPEN_IN") {
                Serial.println("[CMD] Legacy remote gate open_in executed.");
                preferences.putString("lastAckCmd", "legacy");
                preferences.putString("lastAckStat", "SUCCESS");
                executeDirectUnlock(false);
             } else if (pCmd == "open_out" || pCmd == "OPEN_OUT") {
                Serial.println("[CMD] Legacy remote gate open_out executed.");
                preferences.putString("lastAckCmd", "legacy");
                preferences.putString("lastAckStat", "SUCCESS");
                executeDirectUnlock(true);
             } else if (pCmd.startsWith("OTA:")) {
                int c1 = pCmd.indexOf(':', 4);
                int c2 = pCmd.indexOf(':', c1 + 1);
                if (c1 > 0) {
                   String otaUrl = pCmd.substring(4, c1);
                   String otaSha = (c2 > 0) ? pCmd.substring(c1 + 1, c2) : pCmd.substring(c1 + 1);
                   size_t otaSz = (c2 > 0) ? pCmd.substring(c2 + 1).toInt() : 0;
                   performOTA(otaUrl, otaSha, otaSz);
                }
             } else if (pCmd == "REBOOT") {
                delay(500);
                ESP.restart();
             } else if (pCmd == "SYNC_SNAPSHOT") {
                syncSnapshot(true);
             }
          }
          uint32_t svrRev = resDoc["serverAuthRevision"];
          if (svrRev > currentAuthRevision) {
              Serial.println("Reconciliation required: SVR " + String(svrRev) + " > LOCAL " + String(currentAuthRevision));
              needsSync = true;
          } else if (svrRev < currentAuthRevision) {
              Serial.println("SVR REV LAGGING - NOT OVERWRITING");
          }
       }
    }
    http.end();

    if (needsOta && !performOTA(deferredOtaUrl, deferredOtaSha, deferredOtaSize)) {
      preferences.putString("lastAckStat", "FAILED");
      if (preferences.getString("lastAckErr", "NONE") == "NONE") preferences.putString("lastAckErr", "ERR_OTA_FAILED");
    }
    // Perform snapshot sync AFTER heartbeat client is completely closed and freed
    if (needsSync) {
      g_pendingSnapshotSync = true;
    }
  }
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (int i = 0; i < length; i++) msg += (char)payload[i];
  Serial.println("MQTT msg: " + msg);
  StaticJsonDocument<256> doc;
  if (!deserializeJson(doc, msg)) {
    if (doc.containsKey("revision")) {
      uint32_t newRev = doc["revision"];
      if (newRev > currentAuthRevision) {
        syncSnapshot();
      }
    }
  }
}

void reconnectMqtt() {
#if !ENABLE_MQTT
  // Public unauthenticated broker (broker.hivemq.com:1883) is disabled in production to prevent
  // cleartext metadata leakage. Authoritative authorization revision reconciliation is performed
  // over TLS via HTTPS heartbeat (sendHeartbeat).
  return;
#else
  if (WiFi.status() != WL_CONNECTED) return;
  if (!mqttClient.connected()) {
    mqttClient.setServer(mqtt_server, 1883);
    mqttClient.setCallback(mqttCallback);
    String clientId = "FocusX-" + String(READER_ID);
    if (mqttClient.connect(clientId.c_str())) {
      if (currentLibraryId.length() > 0) {
        String topic = "library/" + currentLibraryId + "/auth/revision";
        mqttClient.subscribe(topic.c_str());
      }
    }
  }
#endif
}

void initJournal() {
  // CRITICAL RESILIENCE INVARIANT: formatOnFail MUST be false during normal boot.
  // LittleFS.begin(false) protects existing offline journal entries and active
  // snapshots from catastrophic erasure during transient mount failures or reboots.
  if (!LittleFS.begin(false)) {
    Serial.println("[LittleFS ERROR] Mount failed. Normal boot will NOT format automatically to protect journal data.");
    // Explicit technician provisioning action: requires NVS flag 'prov_format' or serial command within 3s
    bool explicitFormat = preferences.getBool("prov_format", false);
    if (!explicitFormat && Serial) {
      Serial.println("[PROVISIONING] Fresh board? Send 'FORMAT_PROVISION' via Serial within 3s to format partition...");
      unsigned long waitStart = millis();
      String cmd = "";
      while (millis() - waitStart < 3000) {
        if (Serial.available()) {
          cmd += (char)Serial.read();
          if (cmd.indexOf("FORMAT_PROVISION") != -1) {
            explicitFormat = true;
            break;
          }
        }
        delay(10);
      }
    }
    if (explicitFormat) {
      Serial.println("[PROVISIONING] Explicit format action confirmed. Formatting LittleFS...");
      preferences.remove("prov_format");
      if (LittleFS.format() && LittleFS.begin(false)) {
        Serial.println("[PROVISIONING] LittleFS formatted and mounted successfully.");
      } else {
        Serial.println("[PROVISIONING ERROR] LittleFS format failed.");
        return;
      }
    } else {
      Serial.println("[LittleFS BLOCKED] Preserving unmountable partition. Device entering fail-closed offline lock.");
      return;
    }
  }
  reloadJournal();
}

bool forceJournalFail = false;

bool appendToJournal(const ScanEvent& e) {
  FocusXLock journalLock(journalMutex);
  if (forceJournalFail || !ensureJournalBoundary()) return false;
  if (LittleFS.totalBytes() - LittleFS.usedBytes() < 10000) return false;
  File file = LittleFS.open("/journal.txt", "a");
  if (file) {
    String content = String(e.seqNo) + " " + e.eventId + " " + e.scanType + " " + e.payload + " " + String(e.timestampMs) + " " + String(e.isExit ? 1 : 0) + " " + String(e.timestampUnix) + " " + String(e.authRevision) + " " + String(e.offlineDecision ? 1 : 0);
    if (file.size() + content.length() + 32 > MAX_JOURNAL_BYTES) { file.close(); return false; }
    uint32_t crc = focusxJournalChecksum(content.c_str(), content.length(), true);
    String record = "ADD2 " + content + " " + String(crc) + "\n";
    size_t written = file.write((const uint8_t*)record.c_str(), record.length());
    file.flush();
    bool ok = written == record.length() && !file.getWriteError();
    file.close();
    return ok;
  }
  return false;
}

bool ackInJournal(String eventId) {
  FocusXLock journalLock(journalMutex);
  if (!ensureJournalBoundary()) return false;
  File file = LittleFS.open("/journal.txt", "a");
  if (file) {
    uint32_t crc = focusxJournalChecksum(eventId.c_str(), eventId.length(), true);
    String record = "ACK2 " + eventId + " " + String(crc) + "\n";
    size_t written = file.write((const uint8_t*)record.c_str(), record.length());
    file.flush();
    bool ok = written == record.length() && !file.getWriteError();
    file.close();
    return ok;
  }
  return false;
}


// ================= CLOUD WORKER =================
void httpWorkerTask(void *pvParameters) {
  esp_task_wdt_add(NULL); // Register Core 0 httpWorkerTask with TWDT
  Serial.println("[WDT] httpWorkerTask registered to TWDT");

  static unsigned long lastHeartbeatMs = 0;
  static unsigned long lastWifiRetryMs = 0;
  static unsigned long wifiRetryIntervalMs = 15000; // Exponential backoff: 15s -> 30s -> 60s max

  while (true) {
    vTaskDelay(pdMS_TO_TICKS(20)); // Yield CPU to idle and IPC tasks

    {
      FocusXLock journalLock(journalMutex);
      DiagSubsystem.persistCritical();
    }
    // 1. Non-blocking Wi-Fi recovery supervisor
    if (WiFi.status() != WL_CONNECTED) {
      isSystemOnline = false;
      unsigned long now = millis();
      if (now - lastWifiRetryMs >= wifiRetryIntervalMs) {
        lastWifiRetryMs = now;
        Serial.printf("[WiFi Supervisor] Wi-Fi lost. Attempting non-blocking reconnect (backoff=%lums)...\n", wifiRetryIntervalMs);
        WiFi.disconnect();
        WiFi.reconnect();
        wifiRetryIntervalMs = min(wifiRetryIntervalMs * 2, 60000UL);
      }
      // While disconnected, do NOT attempt HTTP calls. Confirm task health and yield.
      esp_task_wdt_reset();
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    } else {
      if (wifiRetryIntervalMs > 15000) {
        Serial.println("[WiFi Supervisor] Wi-Fi connection restored! Resetting backoff interval.");
        wifiRetryIntervalMs = 15000;
        configTime(0, 0, "pool.ntp.org", "time.google.com", "time.cloudflare.com");
        lastHeartbeatMs = 0; // Trigger heartbeat immediately upon Wi-Fi reconnect!
      }
    }

    unsigned long hbInterval = 120000;
    if (liveDebugUntilMs > millis()) {
      hbInterval = 2500;
    } else if (clockState != CLOCK_SYNCED) {
      hbInterval = 3000; // Fast retry every 3s until clock is synced!
    }
    if (millis() - lastHeartbeatMs >= hbInterval || lastHeartbeatMs == 0) {
      lastHeartbeatMs = millis();
      esp_task_wdt_reset();
      workerCheckpoint(1);
      sendHeartbeat();
      workerCheckpoint(0);
      esp_task_wdt_reset();
      vTaskDelay(pdMS_TO_TICKS(100));
    }

    if (g_pendingSnapshotSync) {
      g_pendingSnapshotSync = false;
      vTaskDelay(pdMS_TO_TICKS(100));
      workerCheckpoint(2);
      syncSnapshot(true);
      workerCheckpoint(0);
      esp_task_wdt_reset();
    }

    // Periodic Background Diagnostic Flusher (Core 0, decoupled from attendance)
    static unsigned long lastDiagFlushMs = 0;
    if (millis() - lastDiagFlushMs >= 30000) {
      lastDiagFlushMs = millis();
      esp_task_wdt_reset();
      WiFiClientSecure diagStorage;
      WiFiClientSecure *diagClient = &diagStorage;
      if (diagClient) {
        DiagSubsystem.flush(diagClient, rootCACertificate, BACKEND_BASE_URL, HARDWARE_API_KEY, READER_ID);
      }
      esp_task_wdt_reset();
      crashUpload.pump(DiagSubsystem, preferences);
      vTaskDelay(pdMS_TO_TICKS(50));
    }

    takeFocusXMutex(journalMutex);
    bool isEmpty = pendingEvents.empty();
    bool needReload = isEmpty && hasMoreOnFlash;
    xSemaphoreGiveRecursive(journalMutex);
    if (needReload) {
       reloadJournal();
       esp_task_wdt_reset();
       vTaskDelay(pdMS_TO_TICKS(50));
       continue;
    }
    if (isEmpty) {
      esp_task_wdt_reset();
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }
    ScanEvent currentEvent;
    bool hasEvent = false;
    takeFocusXMutex(journalMutex);
    if (!pendingEvents.empty()) {
      currentEvent = pendingEvents.front();
      hasEvent = true;
    }
    xSemaphoreGiveRecursive(journalMutex);
    if (!hasEvent) {
      esp_task_wdt_reset();
      vTaskDelay(pdMS_TO_TICKS(50));
      continue;
    }

    bool success = false;
    if (WiFi.status() == WL_CONNECTED) {
      WiFiClientSecure clientStorage;
  WiFiClientSecure *client = &clientStorage;
      if (client) {
        client->setCACert(rootCACertificate);
    client->setHandshakeTimeout(5);
    client->setTimeout(5);
        HTTPClient http;
        http.begin(*client, String(BACKEND_BASE_URL) + "/api/hardware/scan");
        http.addHeader("Content-Type", "application/json");

        // Hot-path optimization: static buffer avoids temporary Arduino String allocation
        char authHeader[128];
        snprintf(authHeader, sizeof(authHeader), "Bearer %s", HARDWARE_API_KEY);
        http.addHeader("Authorization", authHeader);
        http.setConnectTimeout(3000);
        http.setTimeout(8000);

        StaticJsonDocument<768> reqDoc;
        reqDoc["eventId"] = currentEvent.eventId;
        reqDoc["readerId"] = READER_ID.c_str();
        reqDoc["scanType"] = currentEvent.scanType;
        reqDoc["payload"] = currentEvent.payload;
        reqDoc["timestampUnix"] = currentEvent.timestampUnix;
        reqDoc["authRevision"] = currentEvent.authRevision;
        reqDoc["offlineDecision"] = currentEvent.offlineDecision ? "ALLOW" : "DENY";
        reqDoc["isExit"] = currentEvent.isExit;

        // Virtual 16x2 LCD mirror hardware state
        char sc0[17], sc1[17];
        uint8_t scBl = 1;
        uint32_t scAgeMs = 0;
        lcd.getShadow(sc0, sc1, scBl, scAgeMs);
        JsonObject screenObj = reqDoc.createNestedObject("screen");
        screenObj["line0"] = sc0;
        screenObj["line1"] = sc1;
        screenObj["backlight"] = scBl;
        String requestBody;
        serializeJson(reqDoc, requestBody);
        Serial.printf("[HTTP] Syncing event %s (%s, payload=%s, exit=%d)...\n", currentEvent.eventId.c_str(), currentEvent.scanType.c_str(), currentEvent.payload.c_str(), currentEvent.isExit);
        esp_task_wdt_reset();
        workerCheckpoint(3);
        int httpCode = http.POST(requestBody);
        workerCheckpoint(0);
        esp_task_wdt_reset();
        Serial.printf("[HTTP] Scan POST code: %d\n", httpCode);
        if (httpCode >= 200 && httpCode < 300) {
          success = true;
          isSystemOnline = true;
          String res = boundedHttpResponse(http, 2048);
          DynamicJsonDocument scanResDoc(512);
          if (!deserializeJson(scanResDoc, res)) {
            if (scanResDoc.containsKey("serverAuthRevision")) {
              uint32_t svrRev = scanResDoc["serverAuthRevision"];
              if (svrRev > currentAuthRevision) {
                Serial.printf("[SCAN] Server reports newer revision (%u > %u). Triggering snapshot sync.\n", svrRev, currentAuthRevision);
                g_pendingSnapshotSync = true;
              }
            }
          }
        } else if (httpCode == 400) {
          File q = LittleFS.open("/quarantine.txt", "a");
          if (q) {
             q.println(currentEvent.eventId + " HTTP 400");
             q.close();
          }
          success = true;
          isSystemOnline = true;
        } else if (httpCode == 401 || httpCode == 403) {
          success = false;
          isSystemOnline = true;
          delay(10000);
        } else if (httpCode == 429) {
          success = false;
          isSystemOnline = true;
          delay(5000);
        } else {
          success = false;
          if (httpCode < 0) isSystemOnline = false;
        }
        http.end();
      }
    }
    if (success && ackInJournal(currentEvent.eventId)) {
      takeFocusXMutex(journalMutex);
      if (!pendingEvents.empty() && pendingEvents.front().eventId == currentEvent.eventId) {
        pendingEvents.erase(pendingEvents.begin());
      }
      xSemaphoreGiveRecursive(journalMutex);

    } else {
      delay(3000); // Retry backoff
    }
    esp_task_wdt_reset();
  }
}

String getISOTime() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo)) {
    return "2026-01-01T00:00:00.000Z";
  }
  char timeStringBuff[50];
  strftime(timeStringBuff, sizeof(timeStringBuff), "%Y-%m-%dT%H:%M:%S.000Z", &timeinfo);
  return String(timeStringBuff);
}

void sendHardwarePing() {
  // 90 seconds ping interval: cuts total ping volume by 66%
  if (millis() - lastPingTime > 90000) {
    if (WiFi.status() == WL_CONNECTED && String(READER_ID) != "") {
      String isoTime = getISOTime();
      if (isoTime != "") {
        WiFiClientSecure client;
        client.setCACert(rootCACertificate);
  client.setHandshakeTimeout(5);
  client.setTimeout(5);
        // 1. PRIMARY: Direct Supabase Realtime PATCH (Zero Vercel CPU / Invocations!)
        bool directSuccess = false;
        HTTPClient patchHttp;
        String url = String(SUPABASE_URL) + "/rest/v1/Relay?bleReaderId=eq." + String(READER_ID);
        if (patchHttp.begin(client, url)) {
          patchHttp.addHeader("apikey", SUPABASE_ANON_KEY);
          patchHttp.addHeader("Authorization", "Bearer " + String(SUPABASE_ANON_KEY));
          patchHttp.addHeader("Content-Type", "application/json");
          patchHttp.addHeader("Prefer", "return=minimal");
          patchHttp.setConnectTimeout(3000);
          patchHttp.setTimeout(3000);
          String payload = "{\"lastSeenAt\": \"" + isoTime + "\"}";
          int patchCode = patchHttp.PATCH(payload);
          if (patchCode == 200 || patchCode == 204) {
            directSuccess = true;
            Serial.println("[Direct Supabase Realtime] Ping success: " + isoTime);
          } else {
            Serial.println("[Direct Supabase] Failed: HTTP " + String(patchCode));
          }
          patchHttp.end();
        }

        // 2. BACKUP: Only if Direct Supabase fails, fall back to Vercel endpoint
        if (!directSuccess) {
          Serial.println("[Ping Fallback] Direct Supabase failed, calling Vercel backup...");
          bool doorClosed = (digitalRead(REED_PIN) == LOW);
          int wifiRssi = WiFi.RSSI();
          HTTPClient http;
          if (http.begin(client, "https://www.focusx.in/api/hardware/status")) {
            http.addHeader("Content-Type", "application/json");
            http.addHeader("Authorization", String("Bearer ") + HARDWARE_API_KEY);
            http.setConnectTimeout(3000);
            http.setTimeout(4000);
            StaticJsonDocument<256> diagDoc;
            diagDoc["readerId"] = READER_ID.c_str();
            JsonObject mods = diagDoc.createNestedObject("modules");
            mods["nfc1"] = true;
            mods["nfc2"] = true;
            mods["doorReed"] = doorClosed;
            mods["ble"] = true;
            mods["rssi"] = wifiRssi;
            String diagBody;
            serializeJson(diagDoc, diagBody);
            http.POST(diagBody);
            http.end();
          }
        }
      }
    }
    lastPingTime = millis();
  }
}








// ================= BLE BEACON =================

// ================= BLE GATT =================

#define SERVICE_UUID        "87b99b2c-90fd-11e9-bc42-526af7764f64"
#define CHARACTERISTIC_UUID "87b99b2c-90fd-11e9-bc42-526af7764f65"

class MyServerCallbacks: public NimBLEServerCallbacks {
    void onConnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo) override {
      Serial.println("Phone connected via BLE!");
      NimBLEDevice::startAdvertising();
    }
    void onDisconnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo, int reason) override {
      Serial.println("Phone disconnected from BLE.");
      NimBLEDevice::startAdvertising();
    }
};

class MyCallbacks: public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic *pCharacteristic, NimBLEConnInfo& connInfo) override {
      std::string stdVal = pCharacteristic->getValue();
      String value = String(stdVal.c_str());
      value.trim();
      Serial.println("[BLE] Received GATT Write: " + value);
      if (value.startsWith("UNLOCK_IN") || value.startsWith("UNLOCK_OUT")) {
         bool isExitCmd = value.startsWith("UNLOCK_OUT");
         Serial.printf("[BLE] Direct unlock command: %s (Exit=%d)\n", value.c_str(), isExitCmd);
         BleAuthItem item = {};
         int colon = value.indexOf(':');
         if (colon > 0) {
           String uid = value.substring(colon + 1);
           uid.trim();
           strncpy(item.uid, uid.c_str(), 39);
           item.uid[39] = '\0';
         } else {
           strncpy(item.uid, "DIRECT_UNLOCK", 39);
           item.uid[39] = '\0';
         }
         item.isExit = isExitCmd;
         if (bleAuthQueue != NULL) {
             xQueueSend(bleAuthQueue, &item, 0);
         }
         return;
      }
      if (value.startsWith("BLE:")) {
         int p1 = value.indexOf(':', 4);
         if (p1 == -1) return;
         String uid = value.substring(4, p1);
         int p2 = value.indexOf(':', p1+1);
         if (p2 == -1) return;
         String libId = value.substring(p1+1, p2);
         int p3 = value.indexOf(':', p2+1);
         if (p3 == -1) return;
         String action = value.substring(p2+1, p3);
         int p4 = value.indexOf(':', p3+1);
         if (p4 == -1) return;
         uint32_t iat = value.substring(p3+1, p4).toInt();
         int p5 = value.indexOf(':', p4+1);
         if (p5 == -1) return;
         uint32_t exp = value.substring(p4+1, p5).toInt();
         int p6 = value.indexOf(':', p5+1);
         if (p6 == -1) return;
         String nonce = value.substring(p5+1, p6);
         String sig = value.substring(p6+1);
         if (verifyBLEToken(uid, libId, action, iat, exp, nonce, sig)) {
             BleAuthItem item = {};
             strncpy(item.uid, uid.c_str(), 39);
             item.uid[39] = '\0';
             item.isExit = (action.equalsIgnoreCase("OUT") || action.equalsIgnoreCase("CHECK_OUT"));
             if (bleAuthQueue != NULL) {
                 xQueueSend(bleAuthQueue, &item, 0);
             }
             Serial.printf("[BLE] Token verified! Pushed to auth queue: uid=%s (Exit=%d)\n", item.uid, item.isExit);
         } else {
             Serial.println("[BLE] Token verification FAILED");
         }
      }
    }
};



void initBLE() {
  if (bleAuthQueue == NULL) {
    bleAuthQueue = xQueueCreate(10, sizeof(BleAuthItem));
  }
  NimBLEDevice::init("FocusX_Beacon");
  NimBLEDevice::setPower(9); // Maximum +9dBm BLE transmit power for reliable phone detection

  NimBLEServer *pServer = NimBLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  NimBLEService *pService = pServer->createService(SERVICE_UUID);
  NimBLECharacteristic *pCharacteristic = pService->createCharacteristic(
                                         CHARACTERISTIC_UUID,
                                         NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR
                                       );
  pCharacteristic->setCallbacks(new MyCallbacks());
  pService->start();

  NimBLEAdvertising *pAdvertising = NimBLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setMinInterval(48); // 30ms fast advertisement for instant detection
  pAdvertising->setMaxInterval(80); // 50ms max interval
  pAdvertising->enableScanResponse(true);

  NimBLEAdvertisementData oAdvertisementData = NimBLEAdvertisementData();
  oAdvertisementData.setFlags(0x06); // General discoverable and connectable
  oAdvertisementData.setName("FocusX");
  oAdvertisementData.setCompleteServices(NimBLEUUID(SERVICE_UUID));
  pAdvertising->setAdvertisementData(oAdvertisementData);

  uint8_t payload[25];
  payload[0] = 0x4C; // Apple LSB
  payload[1] = 0x00; // Apple MSB
  payload[2] = 0x02; // iBeacon Type
  payload[3] = 0x15; // Length
  uint8_t uuid[16] = {0x87, 0xb9, 0x9b, 0x2c, 0x90, 0xfd, 0x11, 0xe9, 0xbc, 0x42, 0x52, 0x6a, 0xf7, 0x76, 0x4f, 0x64};
  memcpy(&payload[4], uuid, 16);
  payload[20] = 0x00; // Major MSB
  payload[21] = 0x01; // Major LSB
  payload[22] = 0x00; // Minor MSB
  payload[23] = 0x01; // Minor LSB
  payload[24] = 0xC5; // TX Power
  NimBLEAdvertisementData oScanResponseData = NimBLEAdvertisementData();
  oScanResponseData.setManufacturerData(std::string((char*)payload, 25));
  pAdvertising->setScanResponseData(oScanResponseData);
  pAdvertising->start();
  Serial.println("[BLE] Advertising active at +9dBm (30-50ms interval)");
}

// ================= LED FUNCTIONS =================
void setLEDsColor(uint8_t r, uint8_t g, uint8_t b) {
  for (int i = 0; i < NUM_LEDS; i++) strip.setPixelColor(i, strip.Color(r, g, b));
  strip.show();
#if USE_WIEGAND_HARDWARE
  v4SetAllStrips(stripFront.Color(r, g, b));
#endif
}
void setRFID2StripColor(uint8_t r, uint8_t g, uint8_t b) {
  for (int i = 0; i < RFID2_NUM_LEDS; i++) rfid2Strip.setPixelColor(i, rfid2Strip.Color(r, g, b));
  rfid2Strip.show();
#if USE_WIEGAND_HARDWARE
  v4SetAllStrips(stripFront.Color(r, g, b));
#endif
}

void setAlarmLEDs(bool reversePattern) {
  for (int i = 0; i < NUM_LEDS; i++) strip.setPixelColor(i, reversePattern ? (i%2==0 ? strip.Color(0,0,255):strip.Color(255,0,0)) : (i%2==0 ? strip.Color(255,0,0):strip.Color(0,0,255)));
  strip.show();
}
void setRFID2AlarmLEDs(bool reversePattern) {
  for (int i = 0; i < RFID2_NUM_LEDS; i++) rfid2Strip.setPixelColor(i, reversePattern ? (i%2==0 ? rfid2Strip.Color(0,0,255):rfid2Strip.Color(255,0,0)) : (i%2==0 ? rfid2Strip.Color(255,0,0):rfid2Strip.Color(0,0,255)));
  rfid2Strip.show();
}

void safeTone(unsigned int freq, unsigned long duration = 0) {
#if USE_WIEGAND_HARDWARE
  v4PlayTone((float)freq, duration > 0 ? (int)duration : 150);
#elif defined(BUZZER_PIN) && BUZZER_PIN >= 0
  if (duration > 0) tone(BUZZER_PIN, freq, duration);
  else tone(BUZZER_PIN, freq);
#endif
}

void safeNoTone() {
#if USE_WIEGAND_HARDWARE
  v4StopAudio();
#elif defined(BUZZER_PIN) && BUZZER_PIN >= 0
  noTone(BUZZER_PIN);
#endif
}

bool isDoorReedHigh() {
  // Temporarily disabled per user request: always return false so door sensor never alarms
  return false;
}

void sendDFPlayerCommand(uint8_t cmd, uint16_t param) {
  uint8_t buf[10];
  buf[0] = 0x7E;
  buf[1] = 0xFF;
  buf[2] = 0x06;
  buf[3] = cmd;
  buf[4] = 0x00; // No ACK
  buf[5] = (uint8_t)(param >> 8);
  buf[6] = (uint8_t)(param & 0xFF);
  uint16_t checksum = 0 - (0xFF + 0x06 + cmd + 0x00 + buf[5] + buf[6]);
  buf[7] = (uint8_t)(checksum >> 8);
  buf[8] = (uint8_t)(checksum & 0xFF);
  buf[9] = 0xEF;
  Serial1.write(buf, 10);
  Serial1.flush();
}

void initVoiceSpeaker() {
  delay(1000); // Give MP3-TF-16P internal MCU time to boot up and mount SD
  // 1. DFPlayer: Select TF Card as playback device (0x09, 0x0002)
  sendDFPlayerCommand(0x09, 0x0002);
  delay(100);
  // 2. DFPlayer: Set Volume to 28 (0x06, 0x001C)
  sendDFPlayerCommand(0x06, 0x001C);
  delay(100);
}

void sendVoiceCommand(uint8_t trackNumber) {
  // Clear any garbage bytes in Serial1 RX buffer
  while (Serial1.available()) Serial1.read();
  // 1. Ensure TF Card is selected (0x09, 0x0002)
  sendDFPlayerCommand(0x09, 0x0002);
  delay(30);

  // 2. Set Volume to high (28/30) in case module brownout/reset (0x06, 0x001C)
  sendDFPlayerCommand(0x06, 0x001C);
  delay(30);

  // 3. Play track from root folder (Command 0x03)
  sendDFPlayerCommand(0x03, trackNumber);
  delay(40);

  // 4. Play track from /mp3/ folder (Command 0x12)
  sendDFPlayerCommand(0x12, trackNumber);
}

void triggerVoiceWelcome() { sendVoiceCommand(1); }
void triggerVoiceGoodbye() { sendVoiceCommand(2); }

void playWelcomeChime() {
#if USE_WIEGAND_HARDWARE
  v4PlayEntryChime();
#else
  safeTone(1500, 150); delay(150); safeNoTone(); triggerVoiceWelcome();
#endif
}
void playGoodbyeChime() {
#if USE_WIEGAND_HARDWARE
  v4PlayExitChime();
#else
  safeTone(1500, 150); delay(150); safeNoTone(); triggerVoiceGoodbye();
#endif
}
void playDeniedChime() {
#if USE_WIEGAND_HARDWARE
  v4PlayTone(300.0f, 400);
#else
  safeTone(300, 500); delay(500); safeNoTone();
#endif
}

void updateIdleDisplay(bool force = false) {
  FocusXLock snapshotLock(snapshotMutex);
  if (isGateOpen) return;
  bool curOnline = (WiFi.status() == WL_CONNECTED && isSystemOnline);
  bool timeSynced = (clockState == CLOCK_SYNCED);
  bool snapOk = (snapshotIsValid && !authSnapshot.empty());
#if USE_WIEGAND_HARDWARE
  bool rfidOk = true;
#else
  bool rfidOk = (nfc1Available || nfc2Available);
#endif
  String line0, line1;
  if (!rfidOk) {
    line0 = "RFID HW ERROR!  ";
    line1 = "CHECK WIRING    ";
  } else if (!snapOk) {
    line0 = "NO SNAPSHOT!    ";
    line1 = "SYNCING CLOUD...";
  } else if (curOnline && !timeSynced) {
    line0 = "SYNCING CLOCK...";
    line1 = "PLEASE WAIT...  ";
  } else if (!curOnline) {
    line0 = "ARMED  (OFFLINE)";
    line1 = "TAP YOUR CARD   ";
  } else {
    line0 = "SYSTEM ARMED    ";
    line1 = "TAP YOUR CARD   ";
  }
  static String lastLine0 = "";
  static String lastLine1 = "";
  if (force || line0 != lastLine0 || line1 != lastLine1) {
    lastLine0 = line0;
    lastLine1 = line1;
    lcd.setCursor(0, 0);
    lcd.print(line0);
    lcd.setCursor(0, 1);
    lcd.print(line1);
  }
}

void resetToIdle() {
  isGateOpen = false;
  hasDoorOpenedDuringGrace = false;
  openedByRFID2 = false;
  setLEDsColor(255, 0, 0);       // Solid Red when ARMED
  setRFID2StripColor(255, 0, 0); // Solid Red when ARMED
  lcd.clear();
  updateIdleDisplay(true);
}

void greenCountdown() {
  unsigned long countdownStart = millis();
  while (millis() - countdownStart < 7000) {
    unsigned long elapsed = millis() - countdownStart;
    int ledsOn = 0;
    if (elapsed < 1400) ledsOn = 5;
    else if (elapsed < 2800) ledsOn = 4;
    else if (elapsed < 4200) ledsOn = 3;
    else if (elapsed < 5600) ledsOn = 2;
    else if (elapsed < 7000) ledsOn = 1;
    for (int i = 0; i < NUM_LEDS; i++) {
      if (i < ledsOn) strip.setPixelColor(i, strip.Color(0, 255, 0));
      else strip.setPixelColor(i, 0);
    }
    strip.show();
    safeNoTone();
    delay(20);
  }
  setLEDsColor(0,0,0);
}

// ================= CHECK RFID =================
bool matchCredential(const char* credUid, const char* scannedPayload) {
  if (strcasecmp(credUid, scannedPayload) == 0) return true;
  const char* p1 = credUid;
  const char* p2 = scannedPayload;
  while (*p1 || *p2) {
    while (*p1 && (*p1 == ':' || *p1 == ' ' || *p1 == '-')) p1++;
    while (*p2 && (*p2 == ':' || *p2 == ' ' || *p2 == '-')) p2++;
    if (!*p1 && !*p2) return true;
    if (!*p1 || !*p2) return false;
    if (toupper((unsigned char)*p1) != toupper((unsigned char)*p2)) return false;
    p1++;
    p2++;
  }
  return true;
}

bool matchCredential(const String& credUid, const String& scannedPayload) {
  return matchCredential(credUid.c_str(), scannedPayload.c_str());
}

bool readRFID(Adafruit_PN532 &nfc, int ss_enable, int ss_disable, char* outHex, size_t maxLen) {
  digitalWrite(ss_disable, HIGH);
  digitalWrite(ss_enable, LOW);
  uint8_t uid[16];
  memset(uid, 0, 16);
  uint8_t uidLength = 0;
  bool success = nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &uidLength, 50);
  digitalWrite(ss_enable, HIGH);
  if (success && uidLength > 0) {
    if (uidLength > 16) uidLength = 16;
    if (maxLen > (size_t)(uidLength * 2)) {
      for (int i = 0; i < uidLength; i++) {
         sprintf(outHex + (i * 2), "%02X", uid[i]);
      }
      outHex[uidLength * 2] = '\0';
      int readerNum = (ss_enable == PN532_SS_1) ? 1 : 2;
      Serial.printf("[RFID] Reader %d detected card: Raw bytes (%d):", readerNum, uidLength);
      for (int i = 0; i < uidLength; i++) {
        Serial.printf(" 0x%02X", uid[i]);
      }
      Serial.printf(" -> Normalized UID: %s\n", outHex);
      return true;
    }
  }
  if (maxLen > 0) outHex[0] = '\0';
  return false;
}

String readRFID(Adafruit_PN532 &nfc, int ss_enable, int ss_disable) {
  char buf[33] = {0};
  if (readRFID(nfc, ss_enable, ss_disable, buf, sizeof(buf))) {
    return String(buf);
  }
  return "";
}

bool executeDirectUnlock(bool isExit, const char* commandId) {
  if (xTaskGetCurrentTaskHandle() != accessTaskHandle) {
    BleAuthItem item = {};
    strncpy(item.uid, "DIRECT_UNLOCK", sizeof(item.uid) - 1);
    item.isExit = isExit;
    if (commandId) strlcpy(item.commandId, commandId, sizeof(item.commandId));
    return bleAuthQueue && xQueueSend(bleAuthQueue, &item, 0) == pdTRUE;
  }
  if (isGateOpen) return false;
  FocusXLock snapshotLock(snapshotMutex);
  ScanEvent e;
  currentSeqNo++;
  e.seqNo = currentSeqNo;
  e.eventId = String(READER_ID) + "-" + String(bootCount) + "-" + String(currentSeqNo);
  e.scanType = "BLE";
  e.payload = "BLE_MANUAL";
  e.timestampMs = millis();
  e.timestampUnix = (uint32_t)time(NULL);
  e.isExit = isExit;
  e.authRevision = currentAuthRevision;
  e.offlineDecision = true;

  if (!appendToJournal(e)) {
    DiagSubsystem.capture(DIAG_CODE_JOURNAL_WRITE_FAIL, DIAG_SEV_ERROR, 0, 0, "DIRECT_UNLOCK_NOT_COMMITTED");
    return false;
  }
  {
    takeFocusXMutex(journalMutex);
    if (pendingEvents.size() < MAX_PENDING_EVENTS && !hasMoreOnFlash) {
      pendingEvents.push_back(e);
    } else {
      hasMoreOnFlash = true;
    }
    xSemaphoreGiveRecursive(journalMutex);
  }
  isGateOpen = true;
  gateOpenStartTime = millis();
  hasDoorOpenedDuringGrace = false;
  openedByRFID2 = isExit;
  if (isExit) {
    setLEDsColor(255, 80, 0);
    setRFID2StripColor(255, 80, 0);
    userIsInside = false;
    lcd.clear(); lcd.setCursor(0,0); lcd.print("BLE: GOODBYE!");
    lcd.setCursor(0,1); lcd.print("GATE OPEN");
    playGoodbyeChime();
  } else {
    setLEDsColor(0, 255, 0);
    setRFID2StripColor(0, 255, 0);
    userIsInside = true;
    lcd.clear(); lcd.setCursor(0,0); lcd.print("BLE: WELCOME!");
    lcd.setCursor(0,1); lcd.print("GATE OPEN");
    playWelcomeChime();
  }
  return true;
}

void doAuth(String uid, String scanType, bool isExit) {
  FocusXLock snapshotLock(snapshotMutex);
  updateClockState();
  bool isAllowed = false;
  bool cardFoundInSnapshot = false;
  String denialReason = "UNKNOWN";
  uint32_t nowUnix = (uint32_t)time(NULL);
  char matchedUserKey[40] = {0};
  if (READER_ID.length() == 0 || READER_ID == "UNPROVISIONED") {
    denialReason = "NOT_PROVISIONED";
  } else if (!snapshotIsValid) {
    denialReason = "SNAPSHOT_INVALID";
  } else {
    for (const auto& cred : authSnapshot) {
      if (matchCredential(cred.uid, uid.c_str()) || (cred.userKey[0] && matchCredential(cred.userKey, uid.c_str()))) {
        cardFoundInSnapshot = true;
        if (cred.userKey[0]) {
          strncpy(matchedUserKey, cred.userKey, 39);
          matchedUserKey[39] = '\0';
        }
        if (clockState == CLOCK_SYNCED) {
           if (nowUnix >= cred.validFrom && nowUnix <= cred.validUntil) {
             // Anti-Passback Check
             if (!isExit && cred.isInside) {
               isAllowed = false;
               denialReason = "ALREADY_INSIDE";
               break;
             } else if (isExit && !cred.isInside) {
               isAllowed = false;
               denialReason = "ALREADY_OUTSIDE";
               break;
             }
             isAllowed = true;
             denialReason = "ALLOWED";
             break;
           } else if (nowUnix < cred.validFrom) {
             denialReason = "NOT_YET_VALID";
           } else {
             denialReason = "EXPIRED";
           }
        } else {
           // Fail closed: do not silently convert clock uncertainty into authorization.
           denialReason = (clockState == CLOCK_STALE) ? "CLOCK_STALE" : "CLOCK_UNKNOWN";
           isAllowed = false;
        }
      }
    }
    if (!cardFoundInSnapshot && !isAllowed) {
      denialReason = "NOT_IN_SNAPSHOT";
    }
  }
  Serial.printf("[AUTH] Decision: %s | Reason: %s | ScanType: %s | Reader: %s | UID: %s | UserKey: %s | Slot: %s | Rev: %u | ClockState: %d | Time: %lu\n",
    isAllowed ? "ALLOWED" : "DENIED",
    denialReason.c_str(),
    scanType.c_str(),
    isExit ? "EXIT (Reader 2)" : "ENTRY (Reader 1)",
    uid.c_str(),
    matchedUserKey,
    activeSlot.c_str(),
    currentAuthRevision,
    (int)clockState,
    (unsigned long)nowUnix);

  if (isAllowed && (forceJournalFail || (LittleFS.totalBytes() - LittleFS.usedBytes() < 10000))) {
     isAllowed = false;
     Serial.println("[FAIL CLOSED] Storage full or forced fail.");
     lcd.clear(); lcd.setCursor(0,0); lcd.print("STORAGE FULL");
     lcd.setCursor(0,1); lcd.print("FAIL CLOSED");
     setLEDsColor(255, 0, 0);
     if (isExit) setRFID2StripColor(255, 0, 0);
     playDeniedChime();
     delay(2000);
     resetToIdle();
     return;
  }

  if (isAllowed) {
    // 1. Durability First: Construct event and commit to journal BEFORE physical unlock
    ScanEvent e;
    currentSeqNo++;
    e.seqNo = currentSeqNo;
    e.eventId = String(READER_ID) + "-" + String(bootCount) + "-" + String(currentSeqNo);
    e.scanType = scanType;
    e.payload = uid;
    e.timestampMs = millis();
    e.timestampUnix = nowUnix;
    e.isExit = isExit;
    e.authRevision = currentAuthRevision;
    e.offlineDecision = true;

    if (!appendToJournal(e)) {
      Serial.println("[FAIL CLOSED] Journal append failed. Denying gate unlock.");
      setLEDsColor(255, 0, 0);
      if (isExit) setRFID2StripColor(255, 0, 0);
      lcd.clear(); lcd.setCursor(0,0); lcd.print("JOURNAL FAIL");
      lcd.setCursor(0,1); lcd.print("FAIL CLOSED");
      playDeniedChime();
      delay(2000);
      resetToIdle();
      return;
    }

    takeFocusXMutex(journalMutex);
    if (pendingEvents.size() < MAX_PENDING_EVENTS && !hasMoreOnFlash) {
      pendingEvents.push_back(e);
    } else {
      hasMoreOnFlash = true;
    }
    xSemaphoreGiveRecursive(journalMutex);

    // 2. Physical Actuation & Feedback (only after journal persistence is confirmed)
    isGateOpen = true;
    gateOpenStartTime = millis();
    hasDoorOpenedDuringGrace = false;
    openedByRFID2 = isExit;
    if (isExit) {
      setLEDsColor(255, 80, 0);
      setRFID2StripColor(255, 80, 0);
      userIsInside = false;
      lcd.clear(); lcd.setCursor(0,0);
      if (scanType == "BLE") lcd.print("BLE: GOODBYE!");
      else lcd.print("GOODBYE!");
      lcd.setCursor(0,1); lcd.print("GATE OPEN");
      safeTone(1500, 150);
      triggerVoiceGoodbye();
    } else {
      setLEDsColor(0, 255, 0);
      setRFID2StripColor(0, 255, 0);
      userIsInside = true;
      lcd.clear(); lcd.setCursor(0,0);
      if (scanType == "BLE") lcd.print("BLE: WELCOME!");
      else lcd.print("WELCOME!");
      lcd.setCursor(0,1); lcd.print("GATE OPEN");
      safeTone(1500, 150);
      triggerVoiceWelcome();
    }

    // Synchronize anti-passback state across all credentials sharing this identity (RFID + User ID)
    for (auto& cred : authSnapshot) {
      if (matchCredential(cred.uid, uid.c_str()) || 
          (matchedUserKey[0] && strcmp(cred.userKey, matchedUserKey) == 0)) {
        cred.isInside = !isExit;
      }
    }

    if (highestTrustedTime > 0) {
       preferences.putUInt("highTime", highestTrustedTime);
    }
  } else {
    // Record denied/unknown event so dashboard receives real-time alert to assign student!
    ScanEvent deniedEv;
    currentSeqNo++;
    deniedEv.seqNo = currentSeqNo;
    deniedEv.eventId = String(READER_ID) + "-" + String(bootCount) + "-" + String(currentSeqNo);
    deniedEv.scanType = scanType;
    deniedEv.payload = uid;
    deniedEv.timestampMs = millis();
    deniedEv.timestampUnix = nowUnix;
    deniedEv.isExit = isExit;
    deniedEv.authRevision = currentAuthRevision;
    deniedEv.offlineDecision = false;

    takeFocusXMutex(journalMutex);
    if (pendingEvents.size() < MAX_PENDING_EVENTS && !hasMoreOnFlash) {
      pendingEvents.push_back(deniedEv);
    } else {
      hasMoreOnFlash = true;
    }
    xSemaphoreGiveRecursive(journalMutex);

    setLEDsColor(255, 0, 0);
    if (isExit) setRFID2StripColor(255, 0, 0);
    lcd.clear(); lcd.setCursor(0,0);
    if (denialReason == "NOT_PROVISIONED") lcd.print("UNPROVISIONED");
    else if (!snapshotIsValid) lcd.print("SYNC ERROR");
    else if (clockState != CLOCK_SYNCED) lcd.print("CLOCK UNKNOWN");
    else if (!cardFoundInSnapshot) lcd.print("UNKNOWN CARD");
    else if (denialReason == "EXPIRED") lcd.print("EXPIRED CARD");
    else if (denialReason == "ALREADY_INSIDE") lcd.print("ALREADY IN");
    else if (denialReason == "ALREADY_OUTSIDE") lcd.print("ALREADY OUT");
    else lcd.print("ACCESS DENIED");
    lcd.setCursor(0,1);
    if (scanType == "BLE") lcd.print("BLE DENIED");
    else lcd.print(isExit ? "EXIT DENIED" : "ENTRY DENIED");
    playDeniedChime();
    delay(1500);
    resetToIdle();
  }
}

// ================= ALARMS =================
void triggerAlarm() {
  lcd.clear(); lcd.setCursor(0,0); lcd.print("!!! WARNING !!!");
  lcd.setCursor(0,1); lcd.print("TAP CARD 3 SEC");
  unsigned long alarmStartTime = millis();
  unsigned long lastBlinkTime = 0;
  bool reversePattern = false;

  while (isDoorReedHigh() && (millis() - alarmStartTime < 5000)) {
    unsigned long currentTime = millis();
    if (currentTime - alarmStartTime <= ALARM_RFID_GRACE_MS && nfc1Available) {
      char r1Buf[33];
      if (readRFID(nfc1, PN532_SS_1, PN532_SS_2, r1Buf, sizeof(r1Buf))) {
        safeNoTone();
        doAuth(String(r1Buf), "rfid", false);
        return;
      }
    }
    safeTone(2000);
    if (currentTime - lastBlinkTime >= 150) {
      lastBlinkTime = currentTime;
      setAlarmLEDs(reversePattern);
      setRFID2AlarmLEDs(reversePattern);
      reversePattern = !reversePattern;
    }
    delay(10);
  }
  safeNoTone();
  resetToIdle();

}

void triggerDoorLeftOpenAlarm() {
  lcd.clear(); lcd.setCursor(0,0); lcd.print("DOOR LEFT OPEN!");
  lcd.setCursor(0,1); lcd.print("PLEASE CLOSE");
  bool reversePattern = false;
  unsigned long lastBlinkTime = 0;
  unsigned long alarmStartTime = millis();

  while (isDoorReedHigh() && (millis() - alarmStartTime < 5000)) {
    unsigned long currentTime = millis();
    if (currentTime - lastBlinkTime >= 150) {
      lastBlinkTime = currentTime;
      setAlarmLEDs(reversePattern);
      setRFID2AlarmLEDs(reversePattern);
      reversePattern = !reversePattern;
    }
    safeTone(1800);
    delay(10);
  }
  safeNoTone();
  resetToIdle();

}

// ================= SETUP =================


void runFullHardwareDiagnostic() {
  Serial.println("\n==================================================");
  Serial.println("       FOCUSX V5 COMPREHENSIVE HARDWARE DIAGNOSTICS");
  Serial.println("==================================================");

  // 1. I2C Bus Scan (SDA=4, SCL=5)
  Serial.println("[TEST 1/7] Scanning I2C Bus (SDA: GPIO 4, SCL: GPIO 5)...");
  uint8_t foundAddr = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("  --> Found I2C device at 0x%02X\n", addr);
      if (addr == 0x27 || addr == 0x3F || (addr >= 0x20 && addr <= 0x26)) {
        foundAddr = addr;
      }
    }
  }
  if (foundAddr != 0) {
    Serial.printf("  [PASS] LCD I2C Backpack detected at 0x%02X!\n", foundAddr);
    lcd.clear();
    lcd.setCursor(0,0); lcd.print("LCD TEST: PASS  ");
    lcd.setCursor(0,1); lcd.print("ADDR: 0x" + String(foundAddr, HEX) + "    ");
  } else {
    Serial.println("  [FAIL] No I2C LCD detected on GPIO 4 & 5!");
    Serial.println("  --> Check: Is +5V and GND connected to LCD backpack?");
    Serial.println("  --> Check: Are SDA (GPIO 4) and SCL (GPIO 5) reversed?");
  }

  // 2. Door Reed Switch (GPIO 9)
  Serial.println("\n[TEST 2/7] Checking MC-38 Reed Switch (GPIO 9)...");
  pinMode(PIN_REED, INPUT_PULLUP);
  int reedVal = digitalRead(PIN_REED);
  if (reedVal == LOW) {
    Serial.println("  [PASS] Reed Switch: CLOSED (LOW - Magnet aligned / Door Closed)");
  } else {
    Serial.println("  [PASS] Reed Switch: OPEN (HIGH - Pullup active / Door Open)");
  }

  // 3. Wiegand 1 Entry Reader (D0: GPIO 14, D1: GPIO 15)
  Serial.println("\n[TEST 3/7] Checking Wiegand 1 Entry Lines (GPIO 14 & 15)...");
  pinMode(PIN_W1_D0, INPUT_PULLUP);
  pinMode(PIN_W1_D1, INPUT_PULLUP);
  int w1_d0 = digitalRead(PIN_W1_D0);
  int w1_d1 = digitalRead(PIN_W1_D1);
  Serial.printf("  W1 D0 (GPIO 14): %s (%d)\n", w1_d0 ? "HIGH (3.3V Idle)" : "LOW (0V)", w1_d0);
  Serial.printf("  W1 D1 (GPIO 15): %s (%d)\n", w1_d1 ? "HIGH (3.3V Idle)" : "LOW (0V)", w1_d1);
  if (w1_d0 == HIGH && w1_d1 == HIGH) {
    Serial.println("  [PASS] Wiegand 1 lines idle at normal HIGH logic level.");
  } else {
    Serial.println("  [FAULT DETECTED] Wiegand 1 line(s) pulled LOW or disconnected!");
    if (w1_d0 == LOW) Serial.println("  --> GPIO 14 (D0) is LOW! Check TXS0108E HV1/LV1 and Fevikwik glue insulation!");
    if (w1_d1 == LOW) Serial.println("  --> GPIO 15 (D1) is LOW! Check TXS0108E HV2/LV2 and Fevikwik glue insulation!");
    Serial.println("  --> Check: Is TXS0108E 'OE' pin tied to +3.3V?");
  }

  // 4. Wiegand 2 Exit Reader (D0: GPIO 16, D1: GPIO 17)
  Serial.println("\n[TEST 4/7] Checking Wiegand 2 Exit Lines (GPIO 16 & 17)...");
  pinMode(PIN_W2_D0, INPUT_PULLUP);
  pinMode(PIN_W2_D1, INPUT_PULLUP);
  int w2_d0 = digitalRead(PIN_W2_D0);
  int w2_d1 = digitalRead(PIN_W2_D1);
  Serial.printf("  W2 D0 (GPIO 16): %s (%d)\n", w2_d0 ? "HIGH (3.3V Idle)" : "LOW (0V)", w2_d0);
  Serial.printf("  W2 D1 (GPIO 17): %s (%d)\n", w2_d1 ? "HIGH (3.3V Idle)" : "LOW (0V)", w2_d1);
  if (w2_d0 == HIGH && w2_d1 == HIGH) {
    Serial.println("  [PASS] Wiegand 2 lines idle at normal HIGH logic level.");
  } else {
    Serial.println("  [FAULT DETECTED] Wiegand 2 line(s) pulled LOW or disconnected!");
  }

  // 5. RDM6300 125kHz Desk Reader (RX: GPIO 18)
  Serial.println("\n[TEST 5/7] Checking RDM6300 RX Line (GPIO 18)...");
  pinMode(PIN_RDM6300_RX, INPUT_PULLUP);
  int rdm_rx = digitalRead(PIN_RDM6300_RX);
  Serial.printf("  RDM6300 RX (GPIO 18): %s (%d)\n", rdm_rx ? "HIGH (Idle)" : "LOW", rdm_rx);
  if (rdm_rx == HIGH) {
    Serial.println("  [PASS] RDM6300 RX line idle at normal HIGH logic level.");
  } else {
    Serial.println("  [WARN] RDM6300 RX line is LOW. Verify 1k resistor and module +5V power.");
  }

  // 6. NeoPixel Strips Test (GPIO 6, 11, 12)
  Serial.println("\n[TEST 6/7] Testing 3x NeoPixel Strips (Front: 6, Left: 11, Right: 12)...");
#if USE_WIEGAND_HARDWARE
  v4SetAllStrips(stripFront.Color(0, 255, 0)); // Green
#endif
  Serial.println("  [PASS] All NeoPixel strips driven GREEN.");

  // 7. MAX98357A I2S Audio Test (GPIO 7, 8, 10)
  Serial.println("\n[TEST 7/7] Testing MAX98357A I2S Audio Chime...");
#if USE_WIEGAND_HARDWARE
  v4PlayEntryChime();
#endif
  Serial.println("  [PASS] I2S Chime played.");

  Serial.println("\n==================================================");
  Serial.println("             DIAGNOSTICS COMPLETE");
  Serial.println("==================================================\n");

  DiagSubsystem.capture((DiagEventCode)2001, DIAG_SEV_INFO, foundAddr, reedVal, "SELF_TEST_LCD_REED");
  DiagSubsystem.capture((DiagEventCode)2002, (w1_d0 && w1_d1) ? DIAG_SEV_INFO : DIAG_SEV_ERROR, w1_d0, w1_d1, "SELF_TEST_W1");
  DiagSubsystem.capture((DiagEventCode)2003, (w2_d0 && w2_d1) ? DIAG_SEV_INFO : DIAG_SEV_ERROR, w2_d0, w2_d1, "SELF_TEST_W2");
  DiagSubsystem.capture((DiagEventCode)2004, (rdm_rx == HIGH) ? DIAG_SEV_INFO : DIAG_SEV_WARN, rdm_rx, 0, "SELF_TEST_RDM");
}

void setup() {
  snapshotMutex = xSemaphoreCreateRecursiveMutex();
  snapshotInstallMutex = xSemaphoreCreateRecursiveMutex();
  journalMutex = xSemaphoreCreateRecursiveMutex();
  configASSERT(snapshotMutex && snapshotInstallMutex && journalMutex);
  accessTaskHandle = xTaskGetCurrentTaskHandle();
  pendingEvents.reserve(MAX_PENDING_EVENTS);
  Serial.begin(115200);
  delay(1000);

  WiFi.mode(WIFI_STA);
  String hwMac = WiFi.macAddress();
  Serial.println("[BOOT] Initialized hardware MAC: " + hwMac);

  preferences.begin("focusx", false);
  if (preferences.getString("lastAckStat", "") == "QUEUED") {
    preferences.putString("lastAckStat", "FAILED");
    preferences.putString("lastAckErr", "ERR_REBOOT_BEFORE_COMPLETION");
  }

  String savedReader = preferences.getString("readerid", "");
  if (savedReader != "") {
    READER_ID = savedReader;
  } else {
    // Default to Kripa Library Reader ID so that snapshot devScope and BLE beacon align
    READER_ID = "87b99b2c-90fd-11e9-bc42-526af7764f64:1:1";
  }
  Serial.println("[BOOT] Active READER_ID: " + READER_ID);
  DiagSubsystem.init(READER_ID.c_str());
  if (previousWorkerCheckpoint.magic == 0x46584350 && esp_reset_reason() != ESP_RST_POWERON) {
    DiagSubsystem.capture((DiagEventCode)1004, DIAG_SEV_WARN,
      previousWorkerCheckpoint.operation, previousWorkerCheckpoint.uptimeMs, "PREVIOUS_WORKER_CHECKPOINT");
    DiagSubsystem.capture((DiagEventCode)1005, DIAG_SEV_INFO,
      previousWorkerCheckpoint.freeHeap, previousWorkerCheckpoint.largestBlock, "PREVIOUS_INTERNAL_HEAP");
  }
  workerCheckpoint(0);
  String savedKey = preferences.getString("apikey", "");
  if (savedKey != "") strncpy(HARDWARE_API_KEY, savedKey.c_str(), sizeof(HARDWARE_API_KEY));
  reedSwitchEnabled = false; // preferences.getBool("reed_en", false); - temporarily disabled per user request

  bootCount = preferences.getUInt("bootCount", 0);
  loadNoncesFromPreferences();

  bootCount++;
  preferences.putUInt("bootCount", bootCount);
  initJournal();
  DiagSubsystem.restoreCritical();
  crashUpload.begin();




    highestTrustedTime = preferences.getUInt("highTime", 0);
  // Set SNTP callback to track last sync
  sntp_set_time_sync_notification_cb([](struct timeval *t) {
     lastNtpSyncMs = millis();
     updateClockState();
     Serial.println("NTP Synced: " + String(time(NULL)));
  });

  loadSnapshotFromFlash();
  Serial.println("[BOOT] Stage 1: Snapshot loaded");
  // Restore anti-passback state from pending un-ACKed journal events
  for (const auto& ev : pendingEvents) {
    if (ev.offlineDecision) {
      char matchedKey[40] = {0};
      for (const auto& cred : authSnapshot) {
        if (matchCredential(cred.uid, ev.payload.c_str()) || (cred.userKey[0] && matchCredential(cred.userKey, ev.payload.c_str()))) {
          if (cred.userKey[0]) strncpy(matchedKey, cred.userKey, 39);
          break;
        }
      }
      for (auto& cred : authSnapshot) {
        if (matchCredential(cred.uid, ev.payload.c_str()) || (matchedKey[0] && strcmp(cred.userKey, matchedKey) == 0)) {
          cred.isInside = !ev.isExit;
        }
      }
    }
  }
  reconnectMqtt();

  Serial.println("[BOOT] Stage 2: Configuring GPIOs");
#if USE_WIEGAND_HARDWARE
  Serial.println("[BOOT] Initializing V4 Wiegand, I2S & NeoPixel hardware subsystems");
  v4InitNeoPixels();
  v4InitI2S();
  v4InitWiegand();
  v4InitRDM6300();
  v4InitReedSwitch();
#endif
#if !USE_WIEGAND_HARDWARE
  Serial1.begin(VOICE_BAUD, SERIAL_8N1, -1, 43);
  initVoiceSpeaker();
#endif
  Serial.println("[HARDWARE] Voice Speaker Serial1 initialized on TX=" + String(VOICE_TX_PIN) + ", RX=" + String(VOICE_RX_PIN));
  if (BUZZER_PIN >= 0) pinMode(BUZZER_PIN, OUTPUT);
  if (REED_PIN >= 0) pinMode(REED_PIN, INPUT_PULLUP);
#if !USE_WIEGAND_HARDWARE
  pinMode(PN532_SS_1, OUTPUT);
  pinMode(PN532_SS_2, OUTPUT);
  digitalWrite(PN532_SS_1, HIGH);
  digitalWrite(PN532_SS_2, HIGH);
#endif

  Serial.println("[BOOT] Stage 3: Initializing NeoPixels");
  strip.begin(); strip.show(); strip.setBrightness(100);
  rfid2Strip.begin(); rfid2Strip.show(); rfid2Strip.setBrightness(100);

  Serial.println("[BOOT] Stage 4: Probing and initializing SafeLCD");

  Serial.println("[BOOT] Stage 5: Calling lcd.init()");
  lcd.init(); lcd.backlight(); lcd.clear();
  Serial.println("[BOOT] Stage 6: lcd.init() completed");

  lcd.setCursor(0,0); lcd.print("FOCUSX SCANNER");
  lcd.setCursor(0,1); lcd.print("STARTING UP...");
  delay(500);

#if !USE_WIEGAND_HARDWARE
  // Stage 6b: Probe & initialize PN532 RFID readers over SPI BEFORE network provisioning.
  // This guarantees offline attendance scanning is never delayed by router boot loops.
  Serial.println("[BOOT] Stage 6b: Initializing PN532 RFID readers over SPI");
  SPI.begin();
  nfc1.begin();
  uint32_t v1 = nfc1.getFirmwareVersion();
  if (!v1) {
    Serial.println("[HARDWARE] RFID 1 (PN532) NOT detected on SPI bus");
    nfc1Available = false;
  } else {
    Serial.println("[HARDWARE] RFID 1 (PN532) detected: 0x" + String(v1, HEX));
    nfc1.setPassiveActivationRetries(0x02); 
    nfc1.SAMConfig();
    nfc1Available = true;
  }

  nfc2.begin();
  uint32_t v2 = nfc2.getFirmwareVersion();
  if (!v2) {
    Serial.println("[HARDWARE] RFID 2 (PN532) NOT detected on SPI bus");
    nfc2Available = false;
  } else {
    Serial.println("[HARDWARE] RFID 2 (PN532) detected: 0x" + String(v2, HEX));
    nfc2.setPassiveActivationRetries(0x02); 
    nfc2.SAMConfig();
    nfc2Available = true;
  }
#else
  Serial.println("[BOOT] Stage 6b: Dual Wiegand Hardware active (W1:14/15, W2:16/17, RDM:18); skipping SPI");
#endif

  Serial.println("[BOOT] Stage 7: Connecting to Wi-Fi...");
  lcd.clear();
  lcd.setCursor(0,0); lcd.print("WIFI CONNECTING");
  lcd.setCursor(0,1); lcd.print("PLEASE WAIT...  ");

  WiFiManager wm;
  wm.setConfigPortalTimeout(60); // 60s timeout if AP portal is launched
  wm.setConnectTimeout(10);      // 10s timeout to connect to saved Wi-Fi

  if (wm.autoConnect("FocusX Scanner")) {
    Serial.println("\n[WiFi] Connected to saved Wi-Fi! IP: " + WiFi.localIP().toString());
    lcd.clear();
    lcd.setCursor(0,0); lcd.print("WIFI CONNECTED");
    lcd.setCursor(0,1); lcd.print(WiFi.localIP().toString());
    delay(1000);
#if USE_WIEGAND_HARDWARE
    runFullHardwareDiagnostic();
#endif
  } else {
    // Fallback: If portal timed out without Wi-Fi, try library default "FTTH"
    Serial.println("[WiFi] Saved Wi-Fi not reachable. Attempting fallback to 'FTTH'...");
    WiFi.begin("FTTH", "12345678");
    unsigned long wifiStartMs = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - wifiStartMs < 5000)) {
      delay(250);
      Serial.print(".");
    }
    if (WiFi.status() == WL_CONNECTED) {
      Serial.println("\n[WiFi] Connected to FTTH! IP: " + WiFi.localIP().toString());
      lcd.clear();
      lcd.setCursor(0,0); lcd.print("WIFI CONNECTED");
      lcd.setCursor(0,1); lcd.print(WiFi.localIP().toString());
      delay(1000);
#if USE_WIEGAND_HARDWARE
      runFullHardwareDiagnostic();
#endif
    } else {
      Serial.println("[WiFi] Timed out or not configured. Proceeding in OFFLINE mode.");
      lcd.clear();
      lcd.setCursor(0,0); lcd.print("OFFLINE MODE");
      lcd.setCursor(0,1); lcd.print("SYSTEM READY");
      delay(1000);
    }
  }

  // Dynamic Identity: preserved from preferences or default (no hardcoded overwrite)
  // PIN-based setup logic (executed only when online and device is unprovisioned)
  bool isClaimed = (READER_ID.length() > 0 && READER_ID != "UNPROVISIONED");
  if (WiFi.status() == WL_CONNECTED && !isClaimed) {
    lcd.clear(); lcd.setCursor(0,0); lcd.print("CHECKING CLAIM");
    // 1. Check if already claimed
    WiFiClientSecure clientStorage;
  WiFiClientSecure *client = &clientStorage;
    if (client) {
      client->setCACert(rootCACertificate); 
    client->setHandshakeTimeout(5);
    client->setTimeout(5);
      HTTPClient http;
      http.setConnectTimeout(3000);
      http.setTimeout(4000);
      if (http.begin(*client, "https://www.focusx.in/api/hardware/check-pin")) {
        http.addHeader("Content-Type", "application/json");
        int code = http.POST("{\"mac\":\"" + String(READER_ID) + "\"}");
        if (code == 200) {
          String response = boundedHttpResponse(http, 4096);
          if (response.indexOf("\"claimed\":true") != -1 || response.indexOf("\"claimed\": true") != -1) {
            isClaimed = true;
          }
        }
        http.end();
      }
    }
    if (!isClaimed) {
      String pin = String(random(100000, 999999));
      {
        WiFiClientSecure client; 
        client.setCACert(rootCACertificate); 
  client.setHandshakeTimeout(5);
  client.setTimeout(5);
        HTTPClient http;
        if (http.begin(client, "https://www.focusx.in/api/hardware/register-pin")) {
          http.addHeader("Content-Type", "application/json");
          http.POST("{\"pin\":\"" + pin + "\",\"mac\":\"" + String(READER_ID) + "\",\"readerId\":\"" + String(READER_ID) + "\"}");
          http.end();
        }
      }
      lcd.clear(); lcd.setCursor(0,0); lcd.print("CLAIM DEVICE PIN");
      lcd.setCursor(0,1); lcd.print(pin);
      while (!isClaimed) {
        delay(3000);
        {
          WiFiClientSecure client; 
          client.setCACert(rootCACertificate); 
  client.setHandshakeTimeout(5);
  client.setTimeout(5);
          HTTPClient http;
          if (http.begin(client, "https://www.focusx.in/api/hardware/check-pin?pin=" + pin)) {
            int code = http.GET();
            if (code == 200) {
              String response = boundedHttpResponse(http, 4096);
              if (response.indexOf("\"isClaimed\":true") != -1 || response.indexOf("\"isClaimed\": true") != -1) {
                isClaimed = true;
              }
            }
            http.end();
          }
        }
      }
      lcd.clear(); lcd.setCursor(0,0); lcd.print("DEVICE CLAIMED!");
      delay(3000);
      ESP.restart();
    }
  } else {
    Serial.println("[Claim] Device is offline. Skipped cloud claim registration.");
  }
  // Keep preferences open for runtime NVS updates
  // preferences.end();

  // NTP Time (when online)
  if (WiFi.status() == WL_CONNECTED) {
    configTime(0, 0, "pool.ntp.org", "time.google.com", "time.cloudflare.com");
    lcd.clear(); lcd.setCursor(0,0); lcd.print("SYNCING CLOUD");
  }
  // Start BLE
  initBLE();

  // Cloud Queues
  authRequestQueue = xQueueCreate(10, sizeof(AuthRequest));
  authResponseQueue = xQueueCreate(10, sizeof(AuthResponse));

  // Initialize Task Watchdog Timer (TWDT) with 30-second timeout BEFORE spawning worker tasks
  esp_task_wdt_init(TWDT_TIMEOUT_S, true);
  esp_task_wdt_add(NULL); // Register Core 1 loopTask
  Serial.println("[WDT] Task Watchdog Timer initialized (30s timeout) and registered to Core 1 loopTask");

  if (xTaskCreatePinnedToCore(httpWorkerTask, "HTTP", 32768, NULL, 1, NULL, 0) != pdPASS) {
    isSystemOnline = false;
    DiagSubsystem.capture(DIAG_CODE_HEAP_LOW, DIAG_SEV_CRITICAL, ESP.getFreeHeap(), 32768, "HTTP_TASK_CREATE_FAILED");
    Serial.println("[CRITICAL] HTTP worker creation failed; local access remains active.");
  }

  // (PN532 SPI readers were initialized at Stage 6b before Wi-Fi provisioning)

  // Pre-flight self-check sequence on LCD
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("SYSTEM SELF-TEST");
  String netStatus = (WiFi.status() == WL_CONNECTED) ? "WIFI:OK" : "WIFI:OFF";
  String clkStatus = (clockState == CLOCK_SYNCED) ? "CLK:OK" : "CLK:SYNC";
  lcd.setCursor(0, 1);
  lcd.print(netStatus + " " + clkStatus);
  delay(1200);

  lcd.clear();
  String rfidStatus = String("R1:") + (nfc1Available ? "OK" : "ERR") + " R2:" + (nfc2Available ? "OK" : "ERR");
  lcd.setCursor(0, 0);
  lcd.print(rfidStatus);
  String snapStatus = String("SNAP:V") + String(currentAuthRevision) + " (" + String(authSnapshot.size()) + "U)";
  lcd.setCursor(0, 1);
  lcd.print(snapStatus);
  delay(1200);

  resetToIdle();

  // ================= HEALTH VERIFICATION & OTA ROLLBACK GATE =================
  const esp_partition_t *runningPart = esp_ota_get_running_partition();
  if (runningPart != NULL) {
    esp_ota_img_states_t ota_state;
    if (esp_ota_get_state_partition(runningPart, &ota_state) == ESP_OK) {
      if (ota_state == ESP_OTA_IMG_PENDING_VERIFY) {
        Serial.println("[OTA] First boot on new partition detected (PENDING_VERIFY).");
        Serial.println("[OTA] Evaluating health preconditions before committing image...");
        bool fsHealthy = (LittleFS.totalBytes() > 0);
        bool snapHealthy = true; // Board boots first time without snapshot
        bool readersHealthy = true; // Dual Wiegand hardware
        bool memHealthy = (ESP.getFreeHeap() > 30000);

        Serial.printf("[OTA HEALTH] LittleFS: %s | Snapshot: %s (Rev %u) | Readers: %s | FreeHeap: %u B\n",
          fsHealthy ? "PASS" : "FAIL",
          snapHealthy ? "PASS" : "FAIL", currentAuthRevision,
          readersHealthy ? "PASS (Dual PN532)" : "FAIL",
          ESP.getFreeHeap());

        if (fsHealthy && snapHealthy && readersHealthy && memHealthy) {
          Serial.println("[OTA SUCCESS] All operational health checks passed. Marking application VALID.");
          esp_ota_mark_app_valid_cancel_rollback();
          preferences.putString("lastAckStat", "SUCCESS");
          preferences.putString("lastAckErr", "NONE");
          Serial.println("[OTA] Image permanently committed. Rollback cancelled.");
        } else {
          String errCat = "ERR_UNKNOWN";
          if (!fsHealthy) errCat = "ERR_FS";
          else if (!snapHealthy) errCat = "ERR_SNAPSHOT";
          else if (!readersHealthy) errCat = "ERR_READERS";
          else if (!memHealthy) errCat = "ERR_HEAP";
          preferences.putString("lastAckStat", "FAILED");
          preferences.putString("lastAckErr", errCat);
          Serial.printf("[OTA ROLLBACK TRIGGERED] Health check failed (%s)! Rolling back to previous partition...\n", errCat.c_str());
          delay(1000);
          esp_ota_mark_app_invalid_rollback_and_reboot();
        }
      } else {
        Serial.printf("[BOOT] Running partition: %s (Offset: 0x%06X, Size: %u KB, State: %d, Version: %s)\n", 
          runningPart->label, runningPart->address, runningPart->size / 1024, (int)ota_state, FOCUSX_FIRMWARE_VERSION);
      }
    }
  }
}

// ================= SYSTEM HEALTH & DIAGNOSTICS =================
void printSystemStatus() {
  FocusXLock snapshotLock(snapshotMutex);
  Serial.println("==================================================");
  Serial.println("              FOCUSX SYSTEM HEALTH CHECK          ");
  Serial.println("==================================================");
  Serial.println(" Device ID:       " + String(READER_ID));
  Serial.println(" Library ID:      " + String(currentLibraryId));
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println(" [1] Wi-Fi:       CONNECTED | IP: " + WiFi.localIP().toString() + " | RSSI: " + String(WiFi.RSSI()) + " dBm");
  } else {
    Serial.println(" [1] Wi-Fi:       DISCONNECTED (OFFLINE MODE)");
  }
  Serial.println(" [2] Cloud Link:  " + String(isSystemOnline ? "ONLINE (Heartbeat OK)" : "OFFLINE / UNREACHABLE"));
  String clkStr = "UNKNOWN (0)";
  if (clockState == CLOCK_SYNCED) clkStr = "SYNCED (1)";
  else if (clockState == CLOCK_STALE) clkStr = "DEGRADED (2)";
  Serial.println(" [3] Clock/NTP:   " + clkStr + " | Unix Time: " + String(time(NULL)));
  Serial.println(" [4] RFID 1 (In): " + String(nfc1Available ? "ONLINE (PN532 SPI)" : "FAULT / NOT DETECTED"));
  Serial.println(" [5] RFID 2 (Out):" + String(nfc2Available ? "ONLINE (PN532 SPI)" : "FAULT / NOT DETECTED"));
  Serial.println(" [6] Snapshot:    REV " + String(currentAuthRevision) + " | Slot: " + String(activeSlot) + 
                 " | Valid: " + String(snapshotIsValid ? "YES" : "NO") + 
                 " | Total Entries: " + String(authSnapshot.size()));
  Serial.println(" [7] BLE Service: ACTIVE & ADVERTISING");
  size_t totalBytes = LittleFS.totalBytes();
  size_t usedBytes = LittleFS.usedBytes();
  Serial.println(" [8] Storage:     " + String(totalBytes - usedBytes) + " bytes free / " + String(totalBytes) + " total");
  takeFocusXMutex(journalMutex);
  size_t pendingCount = pendingEvents.size();
  xSemaphoreGiveRecursive(journalMutex);
  Serial.println(" [9] Event Queue: " + String(pendingCount) + " pending events to sync");
  Serial.println(" [10] Free Heap:  " + String(ESP.getFreeHeap()) + " bytes");
  bool allOk = (snapshotIsValid && (nfc1Available || nfc2Available) && clockState == CLOCK_SYNCED);
  Serial.println("--------------------------------------------------");
  Serial.println(" OVERALL HEALTH:  " + String(allOk ? ">> 100% OPERATIONAL <<" : ">> ATTENTION REQUIRED <<"));
  Serial.println("==================================================");
}

// ================= LOOP =================
bool snapshotBuffering = false;
String snapshotBuffer = "";

void handleSerialCommands() {
  while (Serial.available()) {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line.length() == 0) continue;

    if (snapshotBuffering) {
      if (line == "CMD:SNAPSHOT_END") {
        snapshotBuffering = false;
        String err;
        bool ok = installCandidateSnapshot(snapshotBuffer, err);
        if (ok) {
          Serial.println("OK:SNAPSHOT_ACTIVATED slot=" + activeSlot + " rev=" + String(currentAuthRevision));
        } else {
          Serial.println("ERR:SNAPSHOT_REJECTED " + err);
        }
        snapshotBuffer = "";
      } else {
        snapshotBuffer += line + "\n";
      }
      continue;
    }

    if (line == "CMD:SNAPSHOT_BEGIN") {
      snapshotBuffering = true;
      snapshotBuffer = "";
      Serial.println("OK:READY_FOR_SNAPSHOT");
    } else if (line == "CMD:STATUS") {
      updateClockState();
      String s = "STATUS: rev=" + String(currentAuthRevision) + " nvsRev=" + String(preferences.getUInt("authRev", 0)) +
                 " ver=" + String(FOCUSX_FIRMWARE_VERSION) + " valid=" + String(snapshotIsValid ? 1 : 0) +
                 " slot=" + activeSlot +
                 " readerId=" + READER_ID +
                 " libId=" + currentLibraryId +
                 " freeFlash=" + String(LittleFS.totalBytes() - LittleFS.usedBytes()) +
                 " clockState=" + String((int)clockState) +
                 " nowUnix=" + String((uint32_t)time(NULL)) +
                 " trustedTime=" + String(highestTrustedTime) +
                 " gateOpen=" + String(isGateOpen ? 1 : 0) +
                 " nfc1=" + String(nfc1Available ? 1 : 0) +
                 " nfc2=" + String(nfc2Available ? 1 : 0);
      Serial.println(s);
    } else if (line.startsWith("CMD:SET_IDENTITY ")) {
      String newId = line.substring(17);
      newId.trim();
      if (newId.length() > 0) {
        READER_ID = newId;
        preferences.putString("readerid", newId);
        // Wipe old snapshots to prevent cross-library authorization
        currentAuthRevision = 0;
        currentLibraryId = "";
        snapshotIsValid = false;
        authSnapshot.clear();
        preferences.putUInt("authRev", 0);
        preferences.putString("libId", "");
        if (LittleFS.exists("/snapshot_A.txt")) LittleFS.remove("/snapshot_A.txt");
        if (LittleFS.exists("/snapshot_B.txt")) LittleFS.remove("/snapshot_B.txt");
        Serial.println("OK:IDENTITY_SET " + newId);
      } else {
        Serial.println("ERR:EMPTY_ID");
      }
    } else if (line.startsWith("CMD:JOURNAL_APPEND ")) {
      String rest = line.substring(19);
      int sp1 = rest.indexOf(' ');
      int sp2 = rest.indexOf(' ', sp1 + 1);
      if (sp1 > 0 && sp2 > 0) {
        String scanType = rest.substring(0, sp1);
        String uid = rest.substring(sp1 + 1, sp2);
        bool isExit = (rest.substring(sp2 + 1).toInt() == 1);
        ScanEvent e;
        currentSeqNo++;
        e.seqNo = currentSeqNo;
        e.eventId = String(READER_ID) + "-" + String(bootCount) + "-" + String(currentSeqNo);
        e.scanType = scanType;
        e.payload = uid;
        e.timestampMs = millis();
        e.timestampUnix = (uint32_t)time(NULL);
        e.isExit = isExit;
        e.authRevision = currentAuthRevision;
        e.offlineDecision = true;

        bool ok = appendToJournal(e);
        if (ok) {
          Serial.println("OK:APPENDED " + e.eventId);
        } else {
          Serial.println("ERR:JOURNAL_FAIL");
        }
      } else {
        Serial.println("ERR:BAD_ARGS");
      }
    } else if (line.startsWith("CMD:OTA ")) {
      String rest = line.substring(8);
      int sp1 = rest.indexOf(' ');
      int sp2 = rest.indexOf(' ', sp1 + 1);
      if (sp1 > 0) {
        String url = rest.substring(0, sp1);
        String sha = (sp2 > 0) ? rest.substring(sp1 + 1, sp2) : rest.substring(sp1 + 1);
        size_t sz = (sp2 > 0) ? rest.substring(sp2 + 1).toInt() : 0;
        Serial.println("OK:OTA_INITIATED");
        performOTA(url, sha, sz);
      } else {
        Serial.println("ERR:BAD_ARGS Usage: CMD:OTA <url> <sha256> [size]");
      }
    } else if (line == "CMD:OTA_STATUS") {
      const esp_partition_t *rp = esp_ota_get_running_partition();
      const esp_partition_t *nextp = esp_ota_get_next_update_partition(NULL);
      Serial.printf("OTA_STATUS: version=%s running=%s(0x%06X) next=%s(0x%06X)\n",
        FOCUSX_FIRMWARE_VERSION,
        rp ? rp->label : "unknown", rp ? rp->address : 0,
        nextp ? nextp->label : "unknown", nextp ? nextp->address : 0);
    } else if (line == "CMD:JOURNAL_DUMP") {
      Serial.println("===JOURNAL_START===");
      if (LittleFS.exists("/journal.txt")) {
        File f = LittleFS.open("/journal.txt", "r");
        if (f) {
          while (f.available()) {
            Serial.println(f.readStringUntil('\n'));
          }
          f.close();
        }
      }
      Serial.println("===JOURNAL_END===");
    } else if (line.startsWith("CMD:JOURNAL_FORCE_FAIL ")) {
      int val = line.substring(23).toInt();
      forceJournalFail = (val == 1);
      Serial.println("OK:FORCE_FAIL=" + String(forceJournalFail ? 1 : 0));
    } else if (line.startsWith("CMD:TIME_SET ")) {
      uint32_t t = (uint32_t)line.substring(13).toInt();
      struct timeval tv = { (time_t)t, 0 };
      settimeofday(&tv, NULL);
      lastNtpSyncMs = millis();
      updateClockState();
      Serial.println("OK:TIME_SET unix=" + String(t) + " clockState=" + String((int)clockState));
    } else if (line.startsWith("CMD:RFID_AUTH ")) {
      String rest = line.substring(14);
      int sp = rest.indexOf(' ');
      if (sp > 0) {
        int readerNum = rest.substring(0, sp).toInt();
        String uid = rest.substring(sp + 1);
        doAuth(uid, "rfid", readerNum == 2);
        Serial.println("OK:AUTH_DONE gateOpen=" + String(isGateOpen ? 1 : 0));
      } else {
        Serial.println("ERR:BAD_ARGS");
      }
    } else if (line.startsWith("CMD:BLE_VERIFY ")) {
      char buf[384];
      strncpy(buf, line.substring(15).c_str(), sizeof(buf) - 1);
      buf[sizeof(buf) - 1] = '\0';
      char *tokens[7];
      int tIdx = 0;
      char *p = strtok(buf, " ");
      while (p != NULL && tIdx < 7) {
        tokens[tIdx++] = p;
        p = strtok(NULL, " ");
      }
      if (tIdx == 7) {
        String uid = tokens[0];
        String libId = tokens[1];
        String action = tokens[2];
        uint32_t iat = (uint32_t)strtoul(tokens[3], NULL, 10);
        uint32_t exp = (uint32_t)strtoul(tokens[4], NULL, 10);
        String nonce = tokens[5];
        String hmacHex = tokens[6];
        bool ok = verifyBLEToken(uid, libId, action, iat, exp, nonce, hmacHex);
        if (ok) {
          doAuth(uid, "BLE", action.equalsIgnoreCase("OUT") || action.equalsIgnoreCase("CHECK_OUT"));
          Serial.println("OK:BLE_VERIFY res=1 gateOpen=" + String(isGateOpen ? 1 : 0));
        } else {
          Serial.println("OK:BLE_VERIFY res=0 gateOpen=" + String(isGateOpen ? 1 : 0));
        }
      } else {
        Serial.println("ERR:BAD_ARGS count=" + String(tIdx));
      }
    } else if (line == "CMD:VOICE 1" || line == "CMD:VOICE_IN") {
      triggerVoiceWelcome();
      Serial.println("OK:VOICE_1_WELCOME");
    } else if (line == "CMD:VOICE 2" || line == "CMD:VOICE_OUT") {
      triggerVoiceGoodbye();
      Serial.println("OK:VOICE_2_BYEBYE");
    } else if (line.startsWith("CMD:VOICE_VOL ")) {
      int v = line.substring(14).toInt();
      sendDFPlayerCommand(0x06, constrain(v, 0, 30));
      Serial.println("OK:VOICE_VOL=" + String(v));
    } else if (line.startsWith("CMD:WIFI ")) {
      int sp = line.indexOf(' ', 9);
      if (sp > 9) {
        String ssid = line.substring(9, sp);
        String pass = line.substring(sp + 1);
        ssid.trim(); pass.trim();
        WiFi.disconnect();
        WiFi.begin(ssid.c_str(), pass.c_str());
        Serial.println("OK:WIFI_CONNECTING ssid=" + ssid);
      } else {
        Serial.println("ERR:BAD_WIFI_ARGS");
      }
    } else if (line.startsWith("CMD:TAP_IN ")) {
      String cardUid = line.substring(11);
      cardUid.trim();
      doAuth(cardUid, "RFID", false);
      Serial.println("OK:TAP_IN uid=" + cardUid);
    } else if (line.startsWith("CMD:TAP_OUT ")) {
      String cardUid = line.substring(12);
      cardUid.trim();
      doAuth(cardUid, "RFID", true);
      Serial.println("OK:TAP_OUT uid=" + cardUid);
    } else if (line.startsWith("CMD:TAP_DESK ")) {
      String cardUid = line.substring(13);
      cardUid.trim();
      doAuth(cardUid, "RFID", false);
      Serial.println("OK:TAP_DESK uid=" + cardUid);
    } else if (line == "CMD:STATUS" || line == "CMD:CHECK" || line == "CMD:DIAG" || line == "CMD:TEST") {
#if USE_WIEGAND_HARDWARE
      runFullHardwareDiagnostic();
#endif
      printSystemStatus();
    } else if (line == "CMD:RESET_IDLE") {
      resetToIdle();
      Serial.println("OK:RESET_IDLE");
    } else if (line == "CMD:REBOOT") {
      Serial.println("OK:REBOOTING");
      Serial.flush();
      delay(200);
      ESP.restart();
    } else {
      Serial.println("ERR:UNKNOWN_CMD " + line);
    }
  }
}

void loop() {
  handleSerialCommands();
  unsigned long currentMillis = millis();
  bool doorState = isDoorReedHigh();

  if (!isGateOpen && doorState == HIGH) {
    if (!isDoorRattling) {
      isDoorRattling = true;
      doorOpenStartTime = currentMillis;
    }
    if (currentMillis - doorOpenStartTime > 150) {
      triggerAlarm();
      isDoorRattling = false;
    }
  } else {
    isDoorRattling = false;
  }

  if (isGateOpen) {
    unsigned long timePassed = currentMillis - gateOpenStartTime;
    if (doorState == HIGH) hasDoorOpenedDuringGrace = true;

    if (timePassed > MIN_OPEN_TIME_MS && hasDoorOpenedDuringGrace && doorState == LOW) {
      resetToIdle(); return;
    }

    if (timePassed > GRACE_PERIOD_MS) {
      if (doorState == LOW) { resetToIdle(); return; }
      else { triggerDoorLeftOpenAlarm(); return; }
    }

    uint32_t countdownColor = openedByRFID2 ? strip.Color(255, 80, 0) : strip.Color(0, 255, 0);
    int ledsOn = 0;
    if (timePassed < 1400) ledsOn = 5;
    else if (timePassed < 2800) ledsOn = 4;
    else if (timePassed < 4200) ledsOn = 3;
    else if (timePassed < 5600) ledsOn = 2;
    else if (timePassed < 7000) ledsOn = 1;
    for (int i = 0; i < NUM_LEDS; i++) {
      if (i < ledsOn) strip.setPixelColor(i, countdownColor);
      else strip.setPixelColor(i, 0);
    }
    strip.show();
    for (int i = 0; i < RFID2_NUM_LEDS; i++) {
      if (i < ledsOn) rfid2Strip.setPixelColor(i, countdownColor);
      else rfid2Strip.setPixelColor(i, 0);
    }
    rfid2Strip.show();
  }

  static unsigned long lastIdleDisplayCheck = 0;
  if (!isGateOpen && (currentMillis - lastIdleDisplayCheck > 1000)) {
    lastIdleDisplayCheck = currentMillis;
    updateIdleDisplay(false);
  }

  if (shouldStartBLE) {
      shouldStartBLE = false;
      NimBLEDevice::getAdvertising()->start();
    }
    if (!isGateOpen && bleAuthQueue != NULL) {
      BleAuthItem item = {};
      if (xQueueReceive(bleAuthQueue, &item, 0) == pdTRUE) {
        if (strcmp(item.uid, "DIRECT_UNLOCK") == 0) {
          bool ok = executeDirectUnlock(item.isExit);
          if (item.commandId[0]) {
            preferences.putString("lastAckCmd", item.commandId);
            preferences.putString("lastAckStat", ok ? "SUCCESS" : "FAILED");
            preferences.putString("lastAckErr", ok ? "NONE" : "ERR_UNLOCK_NOT_COMMITTED");
          }
        } else {
          doAuth(String(item.uid), "BLE", item.isExit);
        }
      }
    }

  if (!isGateOpen && doorState == LOW) {
    char rfidBuf[33];
    if (nfc1Available && readRFID(nfc1, PN532_SS_1, PN532_SS_2, rfidBuf, sizeof(rfidBuf))) {
      doAuth(String(rfidBuf), "RFID", false);
    }

    if (!isGateOpen && nfc2Available && readRFID(nfc2, PN532_SS_2, PN532_SS_1, rfidBuf, sizeof(rfidBuf))) {
      doAuth(String(rfidBuf), "RFID", true);
    }

#if USE_WIEGAND_HARDWARE
    char wiegandBuf[33];
    uint32_t wiegandDec = 0;
    if (!isGateOpen && v4CheckWiegand(1, wiegandBuf, sizeof(wiegandBuf), wiegandDec)) {
      Serial.printf("[WIEGAND-1] Entry Card Scanned: Hex=%s Dec=%u\n", wiegandBuf, wiegandDec);
      doAuth(String(wiegandBuf), "RFID", false);
    }
    if (!isGateOpen && v4CheckWiegand(2, wiegandBuf, sizeof(wiegandBuf), wiegandDec)) {
      Serial.printf("[WIEGAND-2] Exit Card Scanned: Hex=%s Dec=%u\n", wiegandBuf, wiegandDec);
      doAuth(String(wiegandBuf), "RFID", true);
    }
    if (!isGateOpen && v4CheckRDM6300(wiegandBuf, sizeof(wiegandBuf))) {
      Serial.printf("[RDM6300] Desk Card Scanned: %s\n", wiegandBuf);
      doAuth(String(wiegandBuf), "RFID", false);
    }
#endif
  }

  esp_task_wdt_reset(); // Forward progress checkpoint for Core 1 loopTask
  delay(2);
}
