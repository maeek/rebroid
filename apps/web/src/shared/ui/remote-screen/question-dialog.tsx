'use client'

import type { ReactNode } from 'react'
import { DialogHeader } from '@/components/ui/dialog'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'

export type QuestionProps = { open: boolean; onOpenChange: (open: boolean) => void }

/** What a person answers before a remote desktop connects: a dialog on desktop and a drawer on phones. */
export const QuestionDialog = ({
  children,
  ...dialog
}: QuestionProps & { onOpenChangeComplete?: (open: boolean) => void; children: ReactNode }) => (
  <ResponsiveDialog {...dialog}>
    <ResponsiveDialogContent dialogClassName='max-w-md'>
      <ResponsiveDialogBody>{children}</ResponsiveDialogBody>
    </ResponsiveDialogContent>
  </ResponsiveDialog>
)

export const QuestionHeading = ({ title, description }: { title: string; description: ReactNode }) => (
  <DialogHeader>
    <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
    <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
  </DialogHeader>
)
