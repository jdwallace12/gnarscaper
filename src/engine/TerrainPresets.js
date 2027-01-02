import { ICONS } from "../ui/icons.js";

export const TERRAIN_PRESETS = [
  {
    id: "giant_peaks",
    name: "Giant Peaks",
    icon: ICONS.giantPeaks,
    description: "Towering alpine horns & razor-sharp ridges",
    seaLevel: 1,
    snowPack: 96,
    baseElevation: 0,
  },
  {
    id: "pillows",
    name: "Pillow Factory",
    icon: ICONS.pillows,
    description:
      "Steep alpine face covered in triangular spine ridges and deep powder pillows",
    seaLevel: 0,
    snowPack: 98,
    baseElevation: 0,
  },
  {
    id: "islands",
    name: "Islands",
    icon: ICONS.islands,
    description: "Volcanic archipelago surrounded by ocean",
    seaLevel: 8,
    snowPack: 42,
    baseElevation: 0,
  },
  {
    id: "rolling_hills",
    name: "Rolling Hills",
    icon: ICONS.rollingHills,
    description: "Wooded pastoral slopes & soft grassy knolls",
    seaLevel: 1,
    snowPack: 28,
    baseElevation: 0,
  },
  {
    id: "steep_deep",
    name: "Steep & Deep",
    icon: ICONS.steepDeep,
    description:
      "Towering 10,000ft wide-open alpine powder face with consistent steep pitch",
    seaLevel: 0,
    snowPack: 98,
    baseElevation: 0,
  },
  {
    id: "classic",
    name: "Classic Alps",
    icon: ICONS.classicAlps,
    description: "Balanced mountain pass & alpine valley",
    seaLevel: 1,
    snowPack: 88,
    baseElevation: 0,
  },
];
