"use client";
import { useEffect, useState } from "react";

/** The current time, moving on in steps, so a sale phase opens and closes on a page that stays open. */
export function useNow(step = 15000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), step);
    return () => window.clearInterval(timer);
  }, [step]);
  return now;
}
