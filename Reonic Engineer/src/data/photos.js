// Draft photo labels (step 2 `photo_label`). Visit mapping is a *hypothesis* made by
// eye: the photo set carries no visit labels, so anything unsure is `unknown`.
// slot: roof | tile | scaffold | cabinet | meter | box | other
export const SLOT_LABELS = {
  cover: 'Roof surfaces to cover',
  nocover: 'Roof surfaces not to cover',
  tile: 'Roof tile close-up',
  scaffold: 'Scaffolding area',
  cabinet: 'Open meter cabinet',
  m180: 'Meter 1.8.0',
  m280: 'Meter 2.8.0',
  box: 'Service connection box',
  tray: 'Needs assignment',
  other: 'Out of scope (heat pump / general)',
}

const P = (n, visit, slot, title, facts, issues = []) => ({
  id: 'p' + String(n).padStart(2, '0'),
  src: `${import.meta.env.BASE_URL}photos/p${String(n).padStart(2, '0')}.jpg`,
  visit, slot, title, facts, issues, mappingConfirmed: false,
})

export const PHOTOS = [
  P(1, 3, 'cabinet', 'Old cabinet, porcelain fuses', 'Small wall cabinet, spinning-disc meter, two porcelain fuse holders, loose wiring on a wooden board.'),
  P(2, 'unknown', 'other', 'Older PV array on a pitched roof', 'Eight-panel PV array on a tiled roof. Could be existing PV, not matched to a visit.'),
  P(3, 'unknown', 'cabinet', 'Open cabinet, spinning-disc meter', 'Cream plastic cabinet, one disc meter, modern MCB row on the right.'),
  P(4, 'unknown', 'other', 'Street view of a house', 'Dark-tiled gable roof partly hidden behind a large tree.'),
  P(5, 'unknown', 'other', 'Oil boiler room', 'Oil burner and two tanks in the cellar.'),
  P(6, 'unknown', 'other', 'Cellar corridor with pipes', 'Heating pipes and a shelf. Out of scope.'),
  P(7, 'unknown', 'other', 'Side garden', 'Lawn, fence, cellar window.'),
  P(8, 'unknown', 'other', 'Overgrown side with conservatory', 'Glass conservatory, overgrown plot.'),
  P(9, 1, 'cover', 'Roof with dormers and skylights', 'Dark concrete tiles, two dormers, two skylights, chimney.'),
  P(10, 3, 'm180', 'Digital display 1.8.0 = 48312.7 kWh', 'Raw visible text: "1.8.0  48312.7 kWh". Digital meter.'),
  P(11, 'unknown', 'other', 'Solar thermal on a pitched roof', 'Two flat collectors flush in a tiled roof.'),
  P(12, 2, 'tray', 'Flat gravel roof, stitched panorama', 'Gravel roof with roof hatch and ladder, visible stitching distortion.', ['Distorted panorama']),
  P(13, 3, 'm180', 'Spinning-disc meter, reading 27519.4', 'Raw visible text: "27519.4 kWh", Ferraris disc meter, screw fuses beside it.'),
  P(14, 'unknown', 'other', 'Boiler room with empty floor area', 'Gas boiler, expansion vessel, free floor space.'),
  P(15, 1, 'scaffold', 'Side passage along house, hedge', 'Paved strip between wall and hedge, roughly 1.5 m.'),
  P(16, 1, 'box', 'Cabinet with digital meter, grey lower box closed', 'Modern cabinet, digital meter, MCBs. Closed grey service box below with no rating visible.', ['Fuse rating not visible']),
  P(17, 'unknown', 'other', 'Cellar window with marked wall', 'Chalk cross on wall, cable on the ground. Heat-pump core-hole marking.'),
  P(18, 1, 'm180', 'Meter display blown out by reflection', 'Digital display overexposed, number unreadable.', ['Glare / reflection', 'Display unreadable']),
  P(19, 'unknown', 'other', 'Utility room with washing machine', 'Gas boiler and shelving.'),
  P(20, 1, 'tray', 'Roof photo, glare and finger in frame', 'Sun flare, finger over the lens, blurry house.', ['Glare / reflection', 'Finger in frame', 'Out of focus']),
  P(21, 3, 'cover', 'Red clay pantile roof, rear view', 'Red pantiles, one dormer, antenna.'),
  P(22, 'unknown', 'box', 'Wall box with large fuse blocks', 'Grey box, three bus-bar fuse blocks, thick cabling.'),
  P(23, 1, 'cabinet', 'Old cabinet: porcelain fuses, disc meter', 'Wooden board, two porcelain fuse pairs, one Ferraris meter, old wiring.'),
  P(24, 1, 'nocover', 'Corrugated roof on outbuilding', 'Weathered corrugated roofing, fibre-cement look. Possible asbestos, verify on site.'),
  P(25, 1, 'cabinet', 'Open cabinet with two meters', 'Old fuse row, one disc meter and one digital meter side by side.'),
  P(26, 2, 'box', 'Service box labelled 3 x 35 A', 'Raw visible text: "3 x 35 A", three fuse blocks, gloved hand.'),
  P(27, 2, 'other', 'Wallbox in garage', 'Existing wall-mounted charger, car parked.'),
  P(28, 1, 'cover', 'Roof, east-west with dormers, antenna', 'Concrete pan tiles, skylights, chimney, antenna mast on the left.'),
  P(29, 'unknown', 'other', 'Boiler and tank room', 'Gas boiler, red vessel, hot water tank.'),
  P(30, 2, 'cover', 'Solar thermal on west face', 'Two collectors on the west face, concrete pan tiles.'),
  P(31, 3, 'tile', 'Red clay tiles seen from window', 'Scalloped red clay tiles, some moss. Could be read as beaver tail.'),
  P(32, 'unknown', 'other', 'Terrace with covered furniture', 'Wooden terrace, covered chairs.'),
  P(33, 1, 'scaffold', 'Narrow passage with bin', 'Narrow gravel strip with a bin and pipes. Clearance unclear.'),
  P(34, 1, 'scaffold', 'Pavement strip beside the house', 'Paved path along gutter side, hedge to the right.'),
  P(35, 1, 'box', 'Cabinet door open, grey box closed', 'Digital meter cabinet, grey service box closed below.', ['Fuse rating not visible']),
  P(36, 1, 'scaffold', 'Side fence and lawn', 'Fence, lawn strip, neighbour building behind.'),
  P(37, 'unknown', 'other', 'Half-timbered house in old town', 'Different building style, possibly the wrong building or a listed house.'),
  P(38, 2, 'tile', 'Dormer cheek with beaver tails', 'Red-brown scalloped tiles with a dormer edge. Beaver tail look.'),
  P(39, 3, 'm180', 'Digital display 1.8.0 = 48312.7 kWh', 'Raw visible text: "1.8.0  48312.7 kWh". Digital meter with red LED.'),
  P(40, 'unknown', 'cabinet', 'Hallway cabinet with digital meter', 'Wall cabinet above coats, digital meter visible.'),
  P(41, 2, 'cabinet', 'Modern cabinet, free space visible', 'White cabinet, two digital meters, free slot on the right.'),
  P(42, 'unknown', 'other', 'Cellar wall with marked core hole', 'Concrete blocks, chalk cross, pipe.'),
  P(43, 2, 'cover', 'Main roof, Frankfurt pan tiles', 'Grey concrete pan tiles with ladder at eaves.'),
  P(44, 'unknown', 'other', 'Bathroom instantaneous heater', 'Small electric heater under a basin.'),
  P(45, 2, 'tile', 'Frankfurt pan tile close-up', 'Close-up of concrete pan tiles with a ladder, moss.'),
  P(46, 'unknown', 'other', 'Cellar boiler room', 'Gas boiler and cylinder tank.'),
  P(47, 'unknown', 'other', 'Kitchen alcove boiler', 'Wall boiler in kitchen cabinet.'),
  P(48, 'unknown', 'other', 'Cellar wall box and water meter', 'Dark cellar, junction box and water pipe.'),
]

// Added by hand for one answer's proof. Kept out of PHOTOS so it is not sorted into any visit's photo lists.
const METER_DISPLAY = {
  id: 'meter-180', src: `${import.meta.env.BASE_URL}photos/meter-180.jpg`, visit: 'unknown', slot: 'm180',
  title: 'Digital meter display', facts: 'Raw visible text: "1.8.0  48312.7 kWh". No meter number is visible.', issues: [], note: 'Added by hand, not matched to a visit.',
}

const CONTROL_BOX = {
  id: 'control-box', src: `${import.meta.env.BASE_URL}photos/control-box.jpg`, visit: 'unknown', slot: 'cabinet',
  title: 'Old meter cabinet', facts: 'One disc meter and four porcelain screw fuses. No control box (EEBUS or relay) is visible.', issues: [], note: 'Added by hand, not matched to a visit.',
}

export const photoById = Object.fromEntries([...PHOTOS, METER_DISPLAY, CONTROL_BOX].map((p) => [p.id, p]))
