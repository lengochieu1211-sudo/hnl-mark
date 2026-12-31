import React from 'react';
import { ChevronDown } from 'lucide-react';
import './disclosure.css';

/** One right-aligned chevron for controlled accordions and native details. */
export function DisclosureChevron() {
  return <ChevronDown size={16} strokeWidth={2.25} className="hnl-disclosure-chevron" aria-hidden="true" />;
}

/** Native summary preserves built-in keyboard, browser open state and child state. */
export function DisclosureSummary({title,trailing}:{title:string;trailing?:React.ReactNode}) {
  return <summary className="hnl-disclosure-trigger hnl-disclosure-summary" data-hnl-disclosure-trigger="true">
    <span className="hnl-disclosure-title">{title}</span>
    {trailing&&<span className="hnl-disclosure-trailing">{trailing}</span>}
    <DisclosureChevron />
  </summary>;
}
