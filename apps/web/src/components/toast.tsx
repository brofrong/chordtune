"use client";

import { Check, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";

import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Tone = "success" | "error";
type Toast = { id: number; text: string; tone: Tone };

const ToastContext = createContext<(text: string, tone?: Tone) => void>(
  () => {},
);

/** `toast('Сохранено')` from anywhere; it slides in at the top and leaves by itself. */
export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const show = useCallback((text: string, tone: Tone = "success") => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { id, text, tone }]);
    setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      // An error is a sentence to read, not a nod.
      tone === "error" ? 4000 : 1800,
    );
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-[70] flex flex-col items-center gap-2 px-4 md:top-20"
      >
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -12, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.95 }}
              transition={spring.pop}
              className="flex max-w-md items-center gap-2.5 rounded-3xl border border-border bg-popover py-2 pr-4 pl-2 font-medium text-popover-foreground text-sm shadow-lg"
            >
              <span
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full [&_svg]:size-4",
                  toast.tone === "success"
                    ? "bg-primary text-primary-foreground"
                    : "bg-destructive text-background",
                )}
              >
                {toast.tone === "success" ? <Check /> : <TriangleAlert />}
              </span>
              {toast.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
