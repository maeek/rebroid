export type DeviceScreenPreview = {
  src: string
  alt: string
  onLoad?: (width: number, height: number) => void
  onError?: () => void
}

/** A captured screen, shown inside the frame instead of in a popup. */
export function DeviceScreenImage({ preview }: { preview: DeviceScreenPreview }) {
  return (
    <img
      src={preview.src}
      alt={preview.alt}
      draggable={false}
      onLoad={event => preview.onLoad?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
      onError={preview.onError}
    />
  )
}
