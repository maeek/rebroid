/** Marks a row still set to the platform default. Hidden from the accessible name so the control keeps its label. */
export const DefaultTag = ({ show }: { show: boolean }) =>
  show ? (
    <span
      aria-hidden='true'
      className='ms-2 inline-flex items-center rounded-control bg-surface-band/70 px-2 py-px align-[0.0625rem] text-[0.6875rem] leading-4 font-medium text-foreground-muted'
    >
      Default
    </span>
  ) : null
