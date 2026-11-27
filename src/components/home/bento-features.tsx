"use client"


const features = [
  {
    title: "Book Your Seat Hassle Free",
    description: "Choose your plan and seat, then complete checkout with your preferred payment method.",
    image: "/booking.svg",
    points: [
      "Quick Booking",
      "Track booking status",
      "Pay Online or at Counter"
    ]
  },
  {
    title: "Track Daily Progress",
    description: "Stay on top of your routine with clear, consistent tracking - every day, without effort.",
    image: "/track-progress.svg",
    points: [
      "Easy Daily Log",
      "Real-Time Insights",
      "Stay Consistent Daily"
    ]
  },
  {
    title: "Your study space, in your pocket",
    description: "Use the app for Bluetooth check-in, your study timeline and access to saved information offline.",
    image: "/mental-health.svg",
    points: [
      "Automatic Bluetooth check-in",
      "Study timeline and streaks",
      "Saved information offline"
    ]
  }
]

export function BentoFeatures() {
  return (
    <section className="py-20 md:py-28 bg-white relative">
      <div className="container max-w-[1200px] mx-auto px-6 md:px-10">
        <div className="text-center mb-16 md:mb-20">
          <h2
            className="text-[32px] md:text-[40px] font-bold tracking-tight text-[#000000]"
            style={{ fontFamily: 'var(--font-inter), sans-serif' }}
          >
            Why Choose FocusX
          </h2>
          <p
            className="mt-4 md:mt-5 text-[16px] md:text-[18px] text-[#475569] max-w-2xl mx-auto leading-relaxed"
            style={{ fontFamily: 'var(--font-inter), sans-serif', fontWeight: 400 }}
          >
            Book a seat, choose how to pay and track your study routine.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-10">
          {features.map((feature, idx) => (
            <div
              key={idx}
              className="bg-white border border-[#E5E7EB] rounded-[24px] p-8 md:p-10 flex flex-col items-center text-center shadow-[0_4px_20px_rgba(0,0,0,0.03)] hover:shadow-[0_8px_30px_rgba(0,0,0,0.06)] motion-safe:transition-shadow motion-safe:duration-150 motion-safe:ease-out"
            >
              <div className="w-full max-w-[200px] h-[180px] mb-8 flex items-center justify-center">
                <img src={feature.image} alt={feature.title} className="w-full h-full object-contain" />
              </div>
              
              <h3 className="text-[20px] font-[600] text-[#1e293b] mb-4" style={{ fontFamily: 'var(--font-inter), sans-serif' }}>
                {feature.title}
              </h3>
              
              <p className="text-[14px] text-[#475569] leading-[22px] mb-8" style={{ fontFamily: 'var(--font-inter), sans-serif', fontWeight: 400 }}>
                {feature.description}
              </p>
              
              <div className="w-full flex flex-col gap-3.5 mt-auto">
                {feature.points.map((point, pIdx) => (
                  <p key={pIdx} className="text-[14px] font-[500] text-[#334155]" style={{ fontFamily: 'var(--font-inter), sans-serif' }}>
                    {point}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
