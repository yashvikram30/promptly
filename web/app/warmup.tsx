"use client";

import { useEffect } from "react";
import { warmBackend } from "@/lib/backend";

// Renders nothing. While a visitor reads the landing page, this wakes the sleeping
// backend and database, so signing in a moment later is fast.
export default function Warmup() {
  useEffect(() => {
    warmBackend();
  }, []);
  return null;
}
