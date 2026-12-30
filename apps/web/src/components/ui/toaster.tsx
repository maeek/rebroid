'use client'

import { createPortal } from 'react-dom'
import { FailureDetails } from '@/components/ui/failure-details'
import {
  Toast,
  ToastAction,
  ToastActions,
  ToastBody,
  ToastClose,
  ToastContent,
  ToastCount,
  ToastDescription,
  ToastIcon,
  ToastProvider,
  ToastSecondaryAction,
  ToastTitle,
  ToastViewport
} from '@/components/ui/toast'
import { Visible } from '@/components/ui/visible'
import { useFullscreenElement } from '@/hooks/use-fullscreen-element'
import { TOAST_LIMIT, toastManager, useToast } from '@/hooks/use-toast'

export function Toaster() {
  const fullscreen = useFullscreenElement()
  const viewport = (
    <ToastViewport>
      <ToastList />
    </ToastViewport>
  )
  return (
    <ToastProvider
      limit={TOAST_LIMIT}
      toastManager={toastManager}
    >
      {/* A screen that fills the display would cover them. */}
      {fullscreen ? createPortal(viewport, fullscreen) : viewport}
    </ToastProvider>
  )
}

function ToastList() {
  const { toasts } = useToast()
  const hiddenBehindFront = toasts.filter(item => item.transitionStatus !== 'ending' && !item.limited).length - 1

  return (
    <>
      {toasts.map((currentToast, index) => {
        const { id, title, description, actionProps } = currentToast
        const variant = currentToast.data?.variant ?? 'neutral'
        const secondaryActionProps = currentToast.data?.secondaryActionProps

        return (
          <Toast
            key={id}
            data-testid={`toast-${variant}`}
            toast={currentToast}
            variant={variant}
          >
            <ToastContent>
              <ToastIcon variant={variant} />
              <ToastBody>
                <Visible when={title}>
                  <ToastTitle>{title}</ToastTitle>
                </Visible>
                <Visible when={description}>
                  <ToastDescription>
                    {description}
                    <Visible when={currentToast.data?.detail}>
                      <span className='block [overflow-wrap:anywhere]'>{currentToast.data?.detail}</span>
                    </Visible>
                  </ToastDescription>
                </Visible>
                <FailureDetails
                  requestId={currentToast.data?.requestId}
                  code={currentToast.data?.errorCode}
                />
                <Visible when={actionProps || secondaryActionProps}>
                  <ToastActions>
                    <Visible when={actionProps}>
                      <ToastAction />
                    </Visible>
                    <Visible when={secondaryActionProps}>
                      <ToastSecondaryAction {...secondaryActionProps} />
                    </Visible>
                  </ToastActions>
                </Visible>
              </ToastBody>
              <ToastClose />
              {index === 0 ? <ToastCount count={hiddenBehindFront} /> : null}
            </ToastContent>
          </Toast>
        )
      })}
    </>
  )
}
