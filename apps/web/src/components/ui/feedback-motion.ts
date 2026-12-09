const fadeTransitionClassName = 'transition-opacity duration-120 ease-[ease-out] motion-reduce:[transition:none]'

export const fieldFeedbackClassName = `${fadeTransitionClassName} opacity-0 data-[visible=true]:opacity-100`

export const feedbackIconClassName =
  'opacity-0 data-[visible=true]:opacity-100 motion-safe:transition-[opacity,filter] motion-safe:duration-120 motion-safe:ease-out motion-safe:data-[visible=false]:blur-(--feedback-blur)'

/** Popups grow out of the control that opened them (Base UI sets --transform-origin to the trigger side). */
export const popupFadeClassName =
  'origin-(--transform-origin) opacity-100 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 transition-[opacity,filter,scale] duration-120 ease-out motion-safe:data-[starting-style]:scale-[0.96] motion-safe:data-[ending-style]:scale-[0.96] motion-safe:data-[starting-style]:blur-(--feedback-blur) motion-safe:data-[ending-style]:blur-(--feedback-blur) motion-reduce:[transition:none]'
