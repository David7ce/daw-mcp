# Devices, presets and automation: what the tools can do

Checked live on 2026-12-12 (Windows 11, Bitwig 6.1.10, Polysynth and EQ-5). Bitwig only.

| Capability | Result | Notes |
|---|---|---|
| List the devices of a track | Works | `list_devices` |
| Load a device by name | Works | `load_device`, appended to the chain |
| Load a preset by name | Works | `load_device({name: "Brighter EQ"})` added an EQ-5 with the preset's gains. `list_devices` shows the device name, not the preset name |
| Search the browser | Works | `search_browser` mixes devices and presets in one result list |
| Delete a device | Works | `delete_device` |
| Read and set remote-control parameters | Works | 8 per page; Polysynth has 9 pages. A value set and restored read back identically |
| Choose which device a write goes to | Works, needs care | Writes go to the cursor device. After `load_device`, call `select_device` before writing |
| Automation | No tool | API 20 has `toggleWriteClipLauncherAutomation` and `Parameter.touch`; not tried |
| Turn clip looping off | Works | `set_clip_length` with `loop: false`; a launched clip played once and stopped by itself |
| Set the tempo | Works | `set_tempo` |
| Put an audio loop into a slot | Works | `insert_file`, on an audio track. A new project has 8 scenes and no tool creates more (`batch_create_clips` adds them when a track is full) |
| Play sections in order | Works | `play_scenes`, 4/4 and one-bar launch quantization |
| Write the arranger timeline | Works, by performance | `play_scenes` with `recordArranger: true`, from the start of the timeline; nothing reads or edits it |
| `get_clip_stats` on arpeggios | Limited | Every chord came back `null`; an A minor progression was suggested as C major |

## Worth building

Nothing now: the loop has what it needs. Automation waits until it does.
