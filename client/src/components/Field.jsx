// Form field wrapper pairing a visible label, required text marker, hint, and aria-describedby error.
import { cloneElement, isValidElement, useId } from "react";

export default function Field({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  children,
  className = "",
}) {
  const generatedId = useId();
  const inputId = htmlFor || generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const enhancedChild = isValidElement(children)
    ? cloneElement(children, {
        id: children.props.id || inputId,
        "aria-describedby":
          [children.props["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined,
        hasError: children.props.hasError ?? Boolean(error),
      })
    : children;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label ? (
        <label htmlFor={inputId} className="text-[13px] font-medium text-[#1C1917] dark:text-[#F5F5F4]">
          {label}
          {required ? (
            <span className="ml-1 text-[12px] font-normal text-[#57534E] dark:text-[#A8A29E]">
              (required)
            </span>
          ) : null}
        </label>
      ) : null}
      {enhancedChild}
      {hint && !error ? (
        <p id={hintId} className="text-[13px] text-[#57534E] dark:text-[#A8A29E]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-[13px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
