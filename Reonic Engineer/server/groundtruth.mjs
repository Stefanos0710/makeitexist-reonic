// Ground truth from the build prompt (section 10), checked against the transcripts. Used as the dataset and for scores.
export const GROUND_TRUTH = {
  v1: { tile: 'Frankfurt pan tile', pitch: 28, replace: 'Yes', active_meters: 2, module14a: 'Module 1', control_box: null },
  v2: { tile: 'Frankfurt pan tile', pitch: 40, replace: 'No', active_meters: 2, module14a: 'Module 1', control_box: 'deferred' },
  v3: { tile: 'Pantile', pitch: 35, replace: 'Not sure', active_meters: 1, module14a: 'Module 1', control_box: 'EEBUS' },
}
