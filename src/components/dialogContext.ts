import { createContext, useContext } from "react";

/**
 * Contexts and hooks for the promise-returning confirm/prompt dialogs.
 * The providers live in ConfirmDialog.tsx and PromptDialog.tsx; keeping the
 * hooks here lets those files export only components (fast refresh).
 */

export type ConfirmOptions = {
  title: string;
  /** Optional body text shown under the title. */
  message?: string;
  /** Button label for the confirm action. Default: "Confirm". */
  confirmLabel?: string;
  /** Button label for the cancel action. Default: "Cancel". */
  cancelLabel?: string;
  /** Style the confirm button as destructive (red). Default: false. */
  destructive?: boolean;
};

export type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

export const ConfirmDialogContext = createContext<ConfirmFn | null>(null);

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmDialogContext);
  if (!ctx) {
    throw new Error(
      "useConfirm must be used inside <ConfirmDialogProvider>. Check App.tsx."
    );
  }
  return ctx;
}

export type PromptOptions = {
  title: string;
  /** Optional helper text shown above the input. */
  message?: string;
  /** Pre-fill the input. */
  defaultValue?: string;
  /** Input placeholder. */
  placeholder?: string;
  /** Button label for the confirm action. Default: "OK". */
  confirmLabel?: string;
  /** Button label for the cancel action. Default: "Cancel". */
  cancelLabel?: string;
  /** Max length enforced on the input. */
  maxLength?: number;
  /** Submit an empty field as "" instead of treating it as cancel. */
  allowEmpty?: boolean;
};

export type PromptFn = (opts: PromptOptions) => Promise<string | null>;

export const PromptDialogContext = createContext<PromptFn | null>(null);

export function usePrompt(): PromptFn {
  const ctx = useContext(PromptDialogContext);
  if (!ctx) {
    throw new Error(
      "usePrompt must be used inside <PromptDialogProvider>. Check App.tsx."
    );
  }
  return ctx;
}
