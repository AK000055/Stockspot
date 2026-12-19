// Responsive animated sheet sliding up on mobile and fading with subtle scale on desktop.
import { useId, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { useMediaQuery } from "../lib/media.js";
import IconButton from "./IconButton.jsx";
import { useDialogAccessibility } from "./Dialog.jsx";

export default function BottomSheet({ open, onClose, title, description, children }) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef(null);
  const isMobile = useMediaQuery("(max-width: 639px)");
  const shouldReduceMotion = useReducedMotion();

  useDialogAccessibility({ open, onClose, panelRef });

  const initialProps = shouldReduceMotion
    ? false
    : isMobile
      ? { opacity: 0, y: 40 }
      : { opacity: 0, scale: 0.96 };

  const exitProps = shouldReduceMotion
    ? { opacity: 0 }
    : isMobile
      ? { opacity: 0, y: 40 }
      : { opacity: 0, scale: 0.96 };

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18 }}
            className="fixed inset-0 bg-[#1C1917]/40 backdrop-blur-[1px]"
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            tabIndex={-1}
            initial={initialProps}
            animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={exitProps}
            transition={{ duration: shouldReduceMotion ? 0 : 0.24, ease: "easeOut" }}
            className="relative z-10 w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-[18px] sm:rounded-[14px] border border-[#E7E5E4] bg-white p-6 shadow-xl dark:border-[#44403C] dark:bg-[#1C1917]"
          >
            <div
              className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#E7E5E4] sm:hidden dark:bg-[#44403C]"
              aria-hidden="true"
            />
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={titleId} className="text-[20px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                  {title}
                </h2>
                {description ? (
                  <p id={descId} className="mt-1 text-[14px] text-[#57534E] dark:text-[#A8A29E]">
                    {description}
                  </p>
                ) : null}
              </div>
              <IconButton label="Close sheet" onClick={onClose} className="-mr-2 -mt-2">
                <X className="h-5 w-5" aria-hidden="true" />
              </IconButton>
            </div>
            <div className="mt-5">{children}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
