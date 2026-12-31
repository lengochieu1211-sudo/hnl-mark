import React from 'react';
import { DisclosureChevron } from './DisclosureHeader';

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
        data-hnl-disclosure-trigger="true"
        className="hnl-disclosure-trigger py-2 px-1"
      >
        {icon && <span className="shrink-0 flex items-center" aria-hidden="true">{icon}</span>}
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium leading-5 text-[#F8FAFC] break-words">{title}</div>
          {subtitle && (
            <div className="text-[12px] text-[#94A3B8] break-words mt-0.5">{subtitle}</div>
          )}
        </div>
        {trailing && <span className="shrink-0 text-xs font-normal text-[#94A3B8] leading-5">{trailing}</span>}
        <DisclosureChevron />
      </button>
      {isOpen && (
        <div className="pb-3.5 pt-1 px-1 space-y-2.5">
          {children}
        </div>
      )}
    </div>
  );
};
