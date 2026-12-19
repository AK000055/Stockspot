// Surface container card with optional restrained Framer Motion lift and press interactions.
import { motion, useReducedMotion } from "framer-motion";

export default function Card({ children, interactive = false, className = "", ...props }) {
  const shouldReduceMotion = useReducedMotion();
  const animateInteractive = interactive && !shouldReduceMotion;

  return (
    <motion.div
      data-card="true"
      whileHover={
        animateInteractive
          ? { y: -2, boxShadow: "0 4px 10px rgba(28, 25, 23, 0.08), 0 14px 32px rgba(28, 25, 23, 0.1)" }
          : undefined
      }
      whileTap={animateInteractive ? { scale: 0.98 } : undefined}
      transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.18, ease: "easeOut" }}
      className={`stockspot-card p-5 ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
}
