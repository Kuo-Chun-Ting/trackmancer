import { loadScore } from '../src/catalog'

// Preserve the four references before combining them into a single recording.
const score = await loadScore(process.argv[2])
for (const track of score.tracks) process.stdout.write(Buffer.from(track.left.buffer))
