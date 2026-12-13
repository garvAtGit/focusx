'use client'

import { useState, useEffect, useRef } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithCustomToken,
  updateProfile,
  type ConfirmationResult,
  type User,
} from 'firebase/auth'
import { auth } from '@/lib/firebase/clientApp'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp"
import { Loader2, Smartphone, ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react'
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon'
import { syncUserOnSignup, checkUserExists, getPostLoginRedirect } from '@/app/actions/auth-actions'
import toast from 'react-hot-toast'

declare global {
  interface Window {
    recaptchaVerifier?: RecaptchaVerifier;
    grecaptcha?: {
      reset(widgetId?: number): void;
    };
  }
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function LoginPage() {
  const searchParams = useSearchParams()
  const partnerIntent = searchParams.get('intent') === 'partner' || searchParams.get('returnUrl') === '/onboarding'
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [loading, setLoading] = useState(false)
  const [step, setStep] = useState<'PHONE' | 'OTP' | 'NAME'>('PHONE')
  const [otpChannel, setOtpChannel] = useState<'WHATSAPP' | 'SMS'>('SMS')
  // Offered only while the server says WhatsApp codes work; SMS is always there.
  const [whatsappReady, setWhatsappReady] = useState(false)
  useEffect(() => {
    let live = true;
    fetch('/api/auth/whatsapp-otp/send')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (live && data?.enabled) { setWhatsappReady(true); setOtpChannel('WHATSAPP'); }
      })
      .catch(() => {});
    return () => { live = false; };
  }, [])
  const [previewOtp, setPreviewOtp] = useState<string | null>(null)
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null)
  
  // Resend OTP state
  const [resendTimer, setResendTimer] = useState(0)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const [checkingExistingSession, setCheckingExistingSession] = useState(true)

  useEffect(() => {
    return () => {
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch {}
        window.recaptchaVerifier = undefined;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('loggedOut') === 'true') {
      auth.signOut();
      window.history.replaceState({}, document.title, window.location.pathname);
      setCheckingExistingSession(false);
      return;
    }

    let isMounted = true;
    const checkSession = async () => {
      try {
        await auth.authStateReady();
        const user = auth.currentUser;
        if (user) {
          // Loop guard: prevent infinite reload cycles between login and protected routes
          try {
            const REDIRECT_GUARD_KEY = 'focusx_login_redirect_attempt';
            const lastAttempt = sessionStorage.getItem(REDIRECT_GUARD_KEY);
            const now = Date.now();
            if (lastAttempt && now - parseInt(lastAttempt, 10) < 6000) {
              console.warn('[AUTH] Rapid redirect loop detected. Aborting auto-redirect to prevent request flood.');
              if (isMounted) setCheckingExistingSession(false);
              return;
            }
            sessionStorage.setItem(REDIRECT_GUARD_KEY, String(now));
          } catch {}

          const idToken = await user.getIdToken();
          const res = await fetch('/api/auth/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken })
          });
          if (res.ok && isMounted) {
            const returnUrl = urlParams.get('returnUrl');
            if (returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//') && returnUrl !== '/login') {
              window.location.href = returnUrl;
              return;
            } else {
              const dest = await getPostLoginRedirect(new URLSearchParams(window.location.search).get('intent') === 'partner' ? 'partner' : undefined);
              if (dest && dest !== '/login' && dest !== window.location.pathname) {
                window.location.href = dest;
                return;
              }
            }
          }
        }
      } catch (err) {
        console.error('Existing session check failed:', err);
      } finally {
        if (isMounted) setCheckingExistingSession(false);
      }
    };

    checkSession();
    return () => { isMounted = false; };
  }, []);

  // Pre-warm reCAPTCHA early so SMS fallback is instant
  const prewarmRecaptcha = () => {
    if (typeof window === 'undefined') return;
    if (!window.recaptchaVerifier) {
      try {
        window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
          size: 'invisible',
        });
        window.recaptchaVerifier.render().catch(() => {});
      } catch {}
    }
  };

  // Handle countdown for resend OTP
  useEffect(() => {
    if (resendTimer > 0) {
      timerRef.current = setTimeout(() => setResendTimer(resendTimer - 1), 1000);
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    }
  }, [resendTimer]);

  // Auto-submit OTP
  const lastSubmittedOtp = useRef('');
  const otpFormRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step === 'OTP' && otp.length === 6 && !loading && otp !== lastSubmittedOtp.current) {
      lastSubmittedOtp.current = otp;
      otpFormRef.current?.requestSubmit();
    }
  }, [otp, step, loading]);

  const getFormattedPhone = () => {
    let digits = phone.replace(/\D/g, '');

    // Strip leading 0 if provided (e.g. 09876543210 -> 9876543210)
    if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }

    if (digits.length === 10) {
      return `+91${digits}`;
    }

    if (digits.length === 12 && digits.startsWith('91')) {
      return `+${digits}`;
    }

    return phone.trim().startsWith('+') ? `+${digits}` : `+91${digits}`;
  };

  async function sendOtp(targetChannel: 'WHATSAPP' | 'SMS') {
    const formattedPhone = getFormattedPhone();
    const digitsOnly = formattedPhone.replace(/\D/g, '');

    if (digitsOnly.length < 10) {
      toast.error('Please enter a valid 10-digit mobile number');
      return;
    }

    setOtpChannel(targetChannel);
    setLoading(true);

    if (targetChannel === 'WHATSAPP') {
      try {
        const res = await fetch('/api/auth/whatsapp-otp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: formattedPhone }),
        });
        const data = await res.json();

        if (!res.ok || data.error) {
          throw new Error(data.error || 'Failed to send WhatsApp OTP');
        }

        setStep('OTP');
        setOtp('');
        lastSubmittedOtp.current = '';
        setResendTimer(30);

        if (data.simulated && data.previewOtp) {
          setPreviewOtp(data.previewOtp);
          toast.success(`WhatsApp OTP (Sandbox): ${data.previewOtp}`, { duration: 6000 });
        } else {
          setPreviewOtp(null);
          toast.success('Verification code sent via WhatsApp!');
        }
      } catch (error: unknown) {
        console.error(error);
        toast.error(getErrorMessage(error, 'Failed to send WhatsApp OTP. Try SMS instead.'));
      } finally {
        setLoading(false);
      }
    } else {
      // SMS channel via Firebase Phone Auth
      try {
        if (!window.recaptchaVerifier) {
          window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
            size: 'invisible',
          });
          await window.recaptchaVerifier.render();
        }

        const appVerifier = window.recaptchaVerifier;
        const confirmation = await signInWithPhoneNumber(auth, formattedPhone, appVerifier);
        setConfirmationResult(confirmation);
        setStep('OTP');
        setOtp('');
        lastSubmittedOtp.current = '';
        setResendTimer(45);
        setPreviewOtp(null);
        toast.success('Verification code sent via SMS!');
      } catch (error: unknown) {
        console.error(error);
        toast.error(getErrorMessage(error, 'We couldn’t send the code. Please try again.'));
        if (window.recaptchaVerifier) {
          window.recaptchaVerifier.render().then((widgetId) => {
            window.grecaptcha?.reset(widgetId);
          });
        }
      } finally {
        setLoading(false);
      }
    }
  }

  function handleSendOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    return sendOtp(whatsappReady ? 'WHATSAPP' : 'SMS');
  }

  const submittingOtpRef = useRef(false)

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault()
    if (otp.length !== 6 || submittingOtpRef.current) return;
    
    submittingOtpRef.current = true;
    setLoading(true)
    const formattedPhone = getFormattedPhone()

    try {
      let firebaseUser: User;

      if (otpChannel === 'WHATSAPP') {
        const res = await fetch('/api/auth/whatsapp-otp/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: formattedPhone, otp }),
        });
        const data = await res.json();

        if (!res.ok || data.error) {
          throw new Error(data.error || 'Invalid OTP code.');
        }

        // Authenticate client with minted custom token
        const cred = await signInWithCustomToken(auth, data.customToken);
        firebaseUser = cred.user;
      } else {
        if (!confirmationResult) {
          throw new Error('OTP session expired. Please request a new code.');
        }
        const result = await confirmationResult.confirm(otp);
        firebaseUser = result.user;
      }

      const idToken = await firebaseUser.getIdToken();
      const dbCheck = await checkUserExists(formattedPhone, idToken);

      if (dbCheck.error) {
        throw new Error(dbCheck.error);
      }

      if (dbCheck.exists) {
        await completeLogin(firebaseUser, formattedPhone, '');
      } else {
        setStep('NAME');
        setLoading(false);
      }
    } catch (error: unknown) {
      console.error(error);
      toast.error(getErrorMessage(error, 'Invalid verification code. Please try again.'));
      setLoading(false);
    } finally {
      submittingOtpRef.current = false;
    }
  }

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      toast.error("Please enter your name");
      return;
    }
    setLoading(true)
    
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error("Authentication lost. Please try again.");
      
      await updateProfile(currentUser, { displayName: name });
      const formattedPhone = getFormattedPhone();
      
      await completeLogin(currentUser, formattedPhone, name);
    } catch (error: unknown) {
      console.error(error)
      toast.error(getErrorMessage(error, "Failed to save profile."))
      setLoading(false)
    }
  }

  async function completeLogin(firebaseUser: User, phone: string, userName: string) {
    try {
      // Force refresh (true) to ensure the ID token was minted in the last 60 seconds
      // Firebase createSessionCookie requires a freshly minted token with recent auth_time
      const idToken = await firebaseUser.getIdToken(true)

      const syncResult = await syncUserOnSignup(idToken, phone, userName)
      if (syncResult && 'error' in syncResult) {
        toast.error(syncResult.error || "An error occurred during signup");
        setLoading(false)
        return
      }

      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      })

      const sessionData = await res.json().catch(() => ({}));

      if (res.ok && sessionData.success) {
        toast.success("Successfully logged in!")
        const urlParams = new URLSearchParams(window.location.search)
        
        if (urlParams.get('popup') === 'true') {
          window.opener?.postMessage({ type: 'LOGIN_SUCCESS', token: idToken }, window.location.origin);
          window.close();
          return;
        }

        const returnUrl = urlParams.get('returnUrl')
        if (returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//')) {
          window.location.href = returnUrl
        } else {
          try {
            const dest = await getPostLoginRedirect(new URLSearchParams(window.location.search).get('intent') === 'partner' ? 'partner' : undefined)
            window.location.href = dest || '/student/dashboard'
          } catch {
            window.location.href = '/student/dashboard'
          }
        }
      } else {
        console.error("Session creation failed:", sessionData);
        toast.error(sessionData.error || "Verified, but failed to create secure session")
        setLoading(false)
      }
    } catch (error: unknown) {
      console.error("completeLogin error:", error)
      toast.error(getErrorMessage(error, "Failed to complete login."))
      setLoading(false)
    }
  }

  if (checkingExistingSession) {
    return (
      <div className="min-h-screen bg-[#FBFBFA] flex flex-col items-center justify-center font-sans">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-500">Checking session...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FBFBFA] flex flex-col justify-between relative overflow-hidden font-sans selection:bg-blue-100 selection:text-blue-900">
      {/* Ambient background canvas */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(59,130,246,0.07),rgba(255,255,255,0))] pointer-events-none" />
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:28px_28px] pointer-events-none" />
      <div className="pointer-events-none absolute -top-40 -left-40 w-96 h-96 bg-blue-500/5 rounded-full blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl" />

      {/* Invisible reCAPTCHA container */}
      <div id="recaptcha-container" />

      {/* Top Navigation Bar */}
      <header className="w-full max-w-6xl mx-auto px-6 py-6 flex items-center justify-between z-20">
        <Link href="/" className="inline-flex items-center gap-2.5 group">
          <Image 
            src="/final-logo.svg" 
            alt="FocusX Logo" 
            width={34} 
            height={34} 
            className="object-contain transition-transform group-hover:scale-105" 
            priority
          />
          <span className="text-xl font-semibold tracking-tight text-slate-900">
            Focus<span className="text-blue-600">X</span>
          </span>
        </Link>

        <Link 
          href="/libraries" 
          className="text-xs sm:text-sm font-medium text-slate-600 hover:text-blue-600 transition-colors inline-flex items-center gap-1.5"
        >
          <span>Explore Libraries</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </header>

      {/* Center Main Content */}
      <main id="main-content" className="flex-1 flex flex-col items-center justify-center px-4 py-6 relative z-10 w-full">
        <motion.div 
          initial={false}
          className="w-full max-w-[420px] bg-white border border-slate-200/90 rounded-2xl p-7 sm:p-9 shadow-xl shadow-slate-200/60 backdrop-blur-sm"
        >
          {/* Card Header */}
          <div className="text-center mb-7">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl border border-blue-100/80 mb-3.5 shadow-2xs">
              <Image src="/final-logo.svg" alt="FocusX Logo" width={26} height={26} className="object-contain" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome</h1>
            <p className="text-sm text-slate-500 mt-1">{partnerIntent ? 'Sign in to list and manage your library' : 'Sign in or create your student account'}</p>
          </div>

          <AnimatePresence mode="wait">
            {step === 'PHONE' && (
              <motion.div
                key="step-phone"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.2 }}
              >
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="phone" className="text-[13px] font-medium text-slate-700">
                      Your phone number
                    </Label>
                    <div className="flex rounded-xl border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-500 transition-all overflow-hidden shadow-2xs">
                      <div className="flex items-center justify-center px-3.5 bg-slate-50 border-r border-slate-200 text-slate-700 text-sm font-semibold select-none">
                        +91
                      </div>
                      <Input 
                        id="phone" 
                        type="tel" 
                        value={phone}
                        onFocus={prewarmRecaptcha}
                        onChange={(e) => {
                          prewarmRecaptcha();
                          const val = e.target.value.replace(/\D/g, '');
                          if (val.length <= 10) setPhone(val);
                        }}
                        placeholder="10-digit mobile number" 
                        inputMode="numeric"
                        autoComplete="tel-national"
                        className="border-0 shadow-none rounded-none focus-visible:ring-0 text-base font-medium h-12 text-slate-900 placeholder:text-slate-400"
                        required 
                        autoFocus
                      />
                    </div>
                  </div>

                  {/* Primary button: WhatsApp when it works, SMS otherwise */}
                  <Button 
                    type="submit" 
                    className="w-full h-12 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-sm hover:shadow transition-all text-sm flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-50 mt-2"
                    disabled={loading || phone.length !== 10}
                  >
                    {loading && (otpChannel === 'WHATSAPP' || !whatsappReady) ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : whatsappReady ? (
                      <WhatsAppIcon className="w-4 h-4 text-white" />
                    ) : (
                      <Smartphone className="w-4 h-4 text-white" />
                    )}
                    <span>{loading && (otpChannel === 'WHATSAPP' || !whatsappReady) ? "Sending code..." : whatsappReady ? "Send OTP via WhatsApp" : "Send code via SMS"}</span>
                  </Button>

                  {whatsappReady && (<>
                  {/* Divider */}
                  <div className="relative my-3">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200/80" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-2.5 text-slate-500 font-medium">or</span>
                    </div>
                  </div>

                  {/* Secondary SMS Fallback Option */}
                  <button
                    type="button"
                    onClick={() => sendOtp('SMS')}
                    disabled={loading || phone.length !== 10}
                    className="w-full h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:border-slate-300 shadow-2xs"
                  >
                    {loading && otpChannel === 'SMS' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                    ) : (
                      <Smartphone className="w-4 h-4 text-slate-500" />
                    )}
                    <span>Send code via SMS</span>
                  </button>
                  </>)}
                </form>
              </motion.div>
            )}

            {step === 'OTP' && (
              <motion.div
                key="step-otp"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.2 }}
              >
                <form ref={otpFormRef} onSubmit={handleVerifyOtp} className="space-y-5">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('PHONE');
                      setOtp('');
                      setResendTimer(0);
                      setPreviewOtp(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 font-medium mb-1 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to mobile number
                  </button>

                  <div className="text-center">
                    <h2 className="text-xl font-semibold tracking-tight text-slate-900">Enter verification code</h2>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      Sent via {otpChannel === 'WHATSAPP' ? 'WhatsApp' : 'SMS'} to{' '}
                      <span className="font-semibold text-slate-800">+91 {phone}</span>
                    </p>
                  </div>

                  {/* Dev Sandbox Preview Badge */}
                  {previewOtp && (
                    <div className="flex items-center justify-center gap-2 py-1.5 px-3 border border-emerald-200/80 rounded-lg text-emerald-800 text-xs font-medium">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Sandbox OTP: <strong className="font-mono font-semibold tracking-wider">{previewOtp}</strong></span>
                    </div>
                  )}

                  <div className="flex justify-center pt-1">
                    <InputOTP 
                      id="otp" 
                      maxLength={6} 
                      value={otp}
                      onChange={(val) => setOtp(val)}
                      autoFocus
                    >
                      <InputOTPGroup>
                        <InputOTPSlot index={0} className="w-12 h-14 text-xl rounded-l-xl" />
                        <InputOTPSlot index={1} className="w-12 h-14 text-xl" />
                        <InputOTPSlot index={2} className="w-12 h-14 text-xl" />
                        <InputOTPSlot index={3} className="w-12 h-14 text-xl" />
                        <InputOTPSlot index={4} className="w-12 h-14 text-xl" />
                        <InputOTPSlot index={5} className="w-12 h-14 text-xl rounded-r-xl" />
                      </InputOTPGroup>
                    </InputOTP>
                  </div>

                  <Button 
                    type="submit" 
                    className="w-full h-12 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-sm shadow-sm transition-all" 
                    disabled={loading || otp.length !== 6}
                  >
                    {loading ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : null}
                    {loading ? "Verifying..." : "Verify & Continue"}
                  </Button>

                  <div className="flex flex-col space-y-2.5 text-center pt-3 border-t border-slate-100">
                    <button 
                      type="button" 
                      onClick={() => resendTimer === 0 ? sendOtp(otpChannel) : undefined}
                      disabled={resendTimer > 0 || loading}
                      className={`text-xs sm:text-sm font-medium ${resendTimer > 0 ? 'text-slate-400 cursor-not-allowed' : 'text-blue-600 hover:underline'}`}
                    >
                      {resendTimer > 0 
                        ? `Resend via ${otpChannel === 'WHATSAPP' ? 'WhatsApp' : 'SMS'} in ${resendTimer}s` 
                        : `Resend via ${otpChannel === 'WHATSAPP' ? 'WhatsApp' : 'SMS'}`}
                    </button>

                    {/* Cross-channel fallback */}
                    {whatsappReady && <button
                      type="button"
                      onClick={() => {
                        const fallbackChannel = otpChannel === 'WHATSAPP' ? 'SMS' : 'WHATSAPP';
                        sendOtp(fallbackChannel);
                      }}
                      disabled={loading}
                      className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>Didn&apos;t receive code?</span>
                      {otpChannel === 'WHATSAPP' ? (
                        <span className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-1">
                          <Smartphone className="w-3.5 h-3.5" /> Send via SMS instead
                        </span>
                      ) : (
                        <span className="text-emerald-600 font-semibold hover:underline inline-flex items-center gap-1">
                          <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366]" /> Send via WhatsApp instead
                        </span>
                      )}
                    </button>}
                  </div>
                </form>
              </motion.div>
            )}

            {step === 'NAME' && (
              <motion.div
                key="step-name"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.2 }}
              >
                <form onSubmit={handleSaveName} className="space-y-4">
                  <div className="text-center mb-4">
                    <h2 className="text-xl font-semibold tracking-tight text-slate-900">What should we call you?</h2>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">Looks like you&apos;re new to FocusX!</p>
                  </div>
                  <Input 
                    id="name" 
                    type="text" 
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name" 
                    className="h-12 text-center text-base rounded-xl border-slate-200"
                    required 
                    autoFocus
                  />

                  <Button type="submit" className="w-full h-12 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-sm" disabled={loading || !name.trim()}>
                    {loading ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : null}
                    {loading ? "Saving..." : "Continue to Dashboard"}
                  </Button>
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-6xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-2 z-20">
        <p>© {new Date().getFullYear()} FocusX. All rights reserved.</p>
        <div className="flex items-center gap-4">
          <Link href="/privacy" className="hover:text-slate-600 transition-colors">Privacy Policy</Link>
          <Link href="/about" className="hover:text-slate-600 transition-colors">About</Link>
          <Link href="/contact" className="hover:text-slate-600 transition-colors">Contact Support</Link>
        </div>
      </footer>
    </div>
  )
}
