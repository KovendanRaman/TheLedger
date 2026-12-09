export default function ScheduleLoading() {
  return (
    <div className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 animate-pulse">
      <div className="flex items-end justify-between px-5 md:px-10 pt-14 pb-6">
        <div className="space-y-2">
          <div className="h-8 w-40 bg-gray-200 dark:bg-white/10 rounded-xl" />
          <div className="h-4 w-56 bg-gray-200 dark:bg-white/10 rounded-lg" />
        </div>
        <div className="h-10 w-28 bg-gray-200 dark:bg-white/10 rounded-full" />
      </div>
      <div className="px-5 md:px-10 space-y-3">
        <div className="h-11 w-full max-w-md bg-gray-200 dark:bg-white/10 rounded-2xl" />
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-white dark:bg-[#1a1a2e] rounded-2xl p-4 border border-border/40 flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gray-200 dark:bg-white/10" />
            <div className="flex-1 space-y-1.5">
              <div className="h-4 w-32 bg-gray-200 dark:bg-white/10 rounded-lg" />
              <div className="h-3 w-24 bg-gray-100 dark:bg-white/5 rounded-lg" />
            </div>
            <div className="h-5 w-20 bg-gray-200 dark:bg-white/10 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
