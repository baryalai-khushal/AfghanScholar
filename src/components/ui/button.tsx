import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva("btn", {
  variants: {
    variant: { primary: "btn-primary", outline: "btn-outline", ghost: "btn-ghost" },
    size: { default: "", small: "btn-small", icon: "btn-icon" },
  },
  defaultVariants: { variant: "primary", size: "default" },
});

export function Button({ className, variant, size, type = "button", ...props }:
  ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
