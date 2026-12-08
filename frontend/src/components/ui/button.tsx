import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import type { ComponentProps } from 'react'

const buttonVariants = cva('account-button', {
  variants: {
    variant: { primary: 'account-button-primary', secondary: 'account-button-secondary' },
  },
  defaultVariants: { variant: 'primary' },
})

export function Button({ asChild = false, variant, className, ...props }: ComponentProps<'button'> & {
  asChild?: boolean
  variant?: 'primary' | 'secondary'
}) {
  const Component = asChild ? Slot : 'button'
  return <Component data-slot="button" className={buttonVariants({ variant, className })} {...props} />
}
