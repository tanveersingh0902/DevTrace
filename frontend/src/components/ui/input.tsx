import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full min-w-0 rounded-md border border-input bg-surface-2 px-3 text-body text-fg placeholder:text-fg-subtle " +
  "transition-colors duration-fast ease-standard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 " +
  "focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) =>
  <input ref={ref} data-slot="input" className={cn(control, "h-9 py-2 file:mr-3 file:rounded-sm file:border-0 file:bg-surface-3 " +
    "file:px-2 file:py-0.5 file:text-small file:text-fg", className)} {...props}/>);
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) =>
  <textarea ref={ref} data-slot="textarea" className={cn(control, "min-h-20 py-2", className)} {...props}/>);
Textarea.displayName = "Textarea";
