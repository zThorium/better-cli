import type { ClientModule } from 'claude-code'

const ICONS = ['▤', '◫', '≡']
const NAMES = ['files', 'sessions', 'timeline']

const Dock: ClientModule<{ color: string }, number> = (props, surface) => {
  const { Box, Text } = surface.elements
  const hovered = surface.state ?? -1
  surface.onPointer(event => {
    const index = Math.floor(event.x / 3)
    if (event.type === 'down' && event.button === 'left' && index >= 0 && index < ICONS.length) {
      surface.post({ open: NAMES[index] })
    } else if (event.type === 'move' || event.type === 'enter') {
      const next = index >= 0 && index < ICONS.length && event.y === 1 ? index : -1
      if (next !== hovered) {
        surface.setState(next)
      }
    } else if (event.type === 'leave' && hovered !== -1) {
      surface.setState(-1)
    }
  })
  return (
    <Box flexDirection="column">
      <Text> </Text>
      <Box flexDirection="row">
        {ICONS.map((icon, index) => (
          <Text key={icon} color={index === hovered ? '#ffd866' : props.color} bold={index === hovered}>{`${icon}  `}</Text>
        ))}
      </Box>
      <Text dimColor>{hovered >= 0 ? NAMES[hovered] : ''}</Text>
    </Box>
  )
}

export default Dock
