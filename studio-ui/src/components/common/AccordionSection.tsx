import React from 'react';
import { ChevronDown } from 'lucide-react';

interface AccordionSectionProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  trailing?: React.ReactNode;
  borderless?: boolean;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

export const AccordionSection: React.FC<AccordionSectionProps> = ({
  title,
  subtitle,
  icon,
  trailing,
  borderless = false,
  isOpen,
  onToggle,
  children,
}) => {
  return (
    <div className={borderless ? "" : "border-b border-white/[0.08]"}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full min-h-[48px] py-2.5 px-1 flex items-center justify-between gap-3 text-left transition-colors hover:bg-white/[0.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B74B]/70 rounded-lg"
      >
        {icon && <span className="shrink-0 flex items-center" aria-hidden="true">{icon}</span>}
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium leading-5 text-[#F8FAFC] truncate">{title}</div>
          {subtitle && (
            <div className="text-[12px] text-[#94A3B8] truncate mt-0.5">{subtitle}</div>
          )}
        </div>
        {trailing && <span className="shrink-0 text-xs font-normal text-[#94A3B8] leading-5">{trailing}</span>}
        <ChevronDown
          aria-hidden="true"
          className={`w-4 h-4 text-[#94A3B8] shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#E2B74B]' : ''
          }`}
        />
      </button>
      {isOpen && (
        <div className="pb-3.5 pt-1 px-1 space-y-2.5">
          {children}
        </div>
      )}
    </div>
  );
};
