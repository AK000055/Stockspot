// Responsive modal sheet presenting from bottom on mobile and centered dialog on desktop.
import { useId, useRef } from "react";
import { X } from "lucide-react";
import IconButton from "./IconButton.jsx";
import { useDialogAccessibility } from "./Dialog.jsx";

export default function BottomSheet({ open, onClose, title, description, children }) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef(null);

  useDialogAccessibility({ open, onClose, panelRef });

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="fixed inset-0 bg-[#1C1917]/40 backdrop-blur-[1px]" aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className="relative z-10 w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-[18px] sm:rounded-[14px] border border-[#E7E5E4] bg-white p-6 shadow-xl"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#E7E5E4] sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-[20px] font-semibold text-[#1C1917]">
              {title}
            </h2>
            {description ? (
              <p id={descId} className="mt-1 text-[14px] text-[#57534E]">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton label="Close sheet" onClick={onClose} className="-mr-2 -mt-2">
            <X className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}
