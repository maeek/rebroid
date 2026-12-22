const linePattern = /^(\s*(?:- +)?)(?:([\w./-]+)(:)(?=\s|$))?(.*)$/

/** YAML with its keys and values coloured like the JSON viewer's. Takes plain block mappings and lists, not all of YAML. */
export const YamlTokens = ({ value }: { value: string }) =>
  value.split('\n').map((line, index, lines) => {
    const [, lead = '', key = '', colon = '', rest = ''] = linePattern.exec(line) ?? []
    return (
      <span key={index}>
        <span className='text-foreground-muted'>{lead}</span>
        <span className='text-primary'>{key}</span>
        <span className='text-foreground-muted'>{colon}</span>
        <span className='text-foreground'>{rest}</span>
        {index < lines.length - 1 ? '\n' : null}
      </span>
    )
  })
