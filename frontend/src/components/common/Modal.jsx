import React from 'react';
import { X } from 'lucide-react';

export const Modal = ({ isOpen, onClose, title, children }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-sysCard border border-sysBorder rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-sysBorder bg-sysSecondary/50">
          <h3 className="text-base font-semibold text-sysText">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-sysMuted hover:text-sysText hover:bg-sysSecondary transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto space-y-4 text-sm text-sysText">
          {children}
        </div>
      </div>
    </div>
  );
};
