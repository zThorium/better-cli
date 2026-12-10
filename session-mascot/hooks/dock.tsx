import type { ClientModule } from 'claude-code'

const ICONS = ['▤', '◫', '≡']
const NAMES = ['files', 'sessions', 'timeline']
const CELL = 4

const Dock: ClientModule<{ color: string }, number> = (props, surface) => {
  const { Box, Text } = surface.elements
  const hovered = surface.state ?? -1
  const indexOf = (x: number): number => {
    const index = Math.floor(x / CELL)
    return index >= 0 && index < ICONS.length ? index : -1
  }
  surface.onPointer(event => {
    const index = indexOf(event.x)
    if (event.type === 'down' && event.button === 'left' && index >= 0) {
      surface.post({ open: NAMES[index] })
    } else if (event.type === 'move' || event.type === 'enter') {
      if (index !== hovered) {
        surface.setState(index)
      }
    } else if (event.type === 'leave' && hovered !== -1) {
      surface.setState(-1)
    }
  })
  return (
    <Box flexDirection="column">
      <Box flexDirection="row">
        {ICONS.map((icon, index) => (
          <Box key={icon} flexDirection="row">
            <Text
              color={index === hovered ? '#0d1117' : props.color}
              backgroundColor={index === hovered ? '#ffd866' : '#30363d'}
              bold
            >{` ${icon} `}</Text>
            <Text>{' '}</Text>
          </Box>
        ))}
      </Box>
      <Text dimColor>{hovered >= 0 ? NAMES[hovered] : ' '}</Text>
    </Box>
  )
}

export default Dock
