export const WHO_LIMITS = {
  pm25: 15,
  pm10: 45,
  no2: 25,
  o3: 100,
  so2: 40,
  co: 4000
};

export const POLLUTANT_META = [
  { key: 'pm2_5', limitKey: 'pm25', label: 'PM2.5', fullName: 'Fine Particulate Matter', unit: 'µg/m³' },
  { key: 'pm10', limitKey: 'pm10', label: 'PM10', fullName: 'Coarse Particulate Matter', unit: 'µg/m³' },
  { key: 'nitrogen_dioxide', limitKey: 'no2', label: 'NO₂', fullName: 'Nitrogen Dioxide', unit: 'µg/m³' },
  { key: 'ozone', limitKey: 'o3', label: 'O₃', fullName: 'Ground-Level Ozone', unit: 'µg/m³' },
  { key: 'sulphur_dioxide', limitKey: 'so2', label: 'SO₂', fullName: 'Sulphur Dioxide', unit: 'µg/m³' },
  { key: 'carbon_monoxide', limitKey: 'co', label: 'CO', fullName: 'Carbon Monoxide', unit: 'µg/m³' }
];

export const EPA_BANDS = [
  {
    level: 0,
    max: 50,
    label: 'Good',
    shortLabel: 'Good',
    colorToken: 'good',
    hex: '#15803d',
    icon: '🟢',
    guidance: 'Air quality is clean and poses little or no risk for outdoor activities.'
  },
  {
    level: 1,
    max: 100,
    label: 'Moderate',
    shortLabel: 'Moderate',
    colorToken: 'moderate',
    hex: '#a16207',
    icon: '🟡',
    guidance: 'Acceptable air quality; unusually sensitive people should reduce heavy prolonged exertion.'
  },
  {
    level: 2,
    max: 150,
    label: 'Unhealthy for Sensitive Groups',
    shortLabel: 'Sensitive',
    colorToken: 'sensitive',
    hex: '#c2410c',
    icon: '🟠',
    guidance: 'Children, seniors, and people with asthma or heart disease should limit prolonged outdoor activity.'
  },
  {
    level: 3,
    max: 200,
    label: 'Unhealthy',
    shortLabel: 'Unhealthy',
    colorToken: 'unhealthy',
    hex: '#b91c1c',
    icon: '🔴',
    guidance: 'Everyone may begin to experience health effects; wear a snug N95 mask outdoors.'
  },
  {
    level: 4,
    max: 300,
    label: 'Very Unhealthy',
    shortLabel: 'Very Unhealthy',
    colorToken: 'very-unhealthy',
    hex: '#7e22ce',
    icon: '🟣',
    guidance: 'Health alert: avoid outdoor workouts, keep windows sealed, and run HEPA indoor filtration.'
  },
  {
    level: 5,
    max: Infinity,
    label: 'Hazardous',
    shortLabel: 'Hazardous',
    colorToken: 'hazardous',
    hex: '#881337',
    icon: '🛑',
    guidance: 'Emergency air conditions: stay indoors with filtration and postpone all non-essential travel.'
  }
];

export const HEALTH_PROFILES = [
  { id: 'general', label: 'General Adult', icon: '🧑', sensitive: false, summary: 'Standard outdoor baseline' },
  { id: 'child', label: 'Child', icon: '🧒', sensitive: true, summary: 'Developing lungs · +1 safety buffer' },
  { id: 'senior', label: 'Senior (65+)', icon: '👵', sensitive: true, summary: 'Cardio-respiratory caution · +1 buffer' },
  { id: 'asthma', label: 'Asthma / Respiratory', icon: '🫁', sensitive: true, summary: 'Airway protection · +1 safety buffer' },
  { id: 'athlete', label: 'Outdoor Athlete', icon: '🏃', sensitive: false, summary: 'High breathing rate · escalated >= 75 AQI' },
  { id: 'pregnant', label: 'Pregnant', icon: '🤰', sensitive: true, summary: 'Maternal & fetal shield · +1 buffer' }
];

export function getAqiCategory(usAqi) {
  const val = Math.max(0, Number(usAqi) || 0);
  for (const band of EPA_BANDS) {
    if (val <= band.max) {
      return { ...band, aqi: Math.round(val) };
    }
  }
  return { ...EPA_BANDS[5], aqi: Math.round(val) };
}

export function computeWhoRatios(pollutants = {}) {
  const items = POLLUTANT_META.map(meta => {
    const raw = Number(pollutants?.[meta.key]);
    const value = Number.isFinite(raw) && raw >= 0 ? raw : 0;
    const limit = WHO_LIMITS[meta.limitKey];
    const ratio = value / limit;
    return {
      key: meta.key,
      limitKey: meta.limitKey,
      label: meta.label,
      fullName: meta.fullName,
      unit: meta.unit,
      value,
      limit,
      ratio: Number(ratio.toFixed(2)),
      percentOfLimit: Math.round(ratio * 100),
      exceeds: ratio > 1
    };
  });

  const sorted = [...items].sort((a, b) => b.ratio - a.ratio);
  return {
    items,
    dominantPollutant: sorted[0] || items[0]
  };
}

export function buildHealthAdvisory(usAqi, pollutants = {}, profileId = 'general') {
  const aqi = Math.max(0, Number(usAqi) || 0);
  const baseCategory = getAqiCategory(aqi);
  const profile = HEALTH_PROFILES.find(p => p.id === profileId) || HEALTH_PROFILES[0];

  const shouldEscalate =
    (profile.sensitive && baseCategory.level >= 1 && baseCategory.level < 5) ||
    (profile.id === 'athlete' && aqi >= 75 && baseCategory.level < 5);

  const effectiveLevel = shouldEscalate ? baseCategory.level + 1 : baseCategory.level;
  const effectiveCategory = EPA_BANDS[effectiveLevel] || baseCategory;
  const { dominantPollutant } = computeWhoRatios(pollutants);

  let maskAdvice = 'No mask needed for routine errands.';
  let outdoorExercise = 'Full-intensity outdoor exercise is safe.';
  let ventilationAdvice = 'Open windows for natural cross-ventilation.';
  const commuteTips = [];

  if (effectiveLevel === 1) {
    maskAdvice = 'Optional cloth/surgical mask near heavy traffic junctions.';
    outdoorExercise = 'Moderate outdoor activity fine; hydrate and monitor breath.';
    ventilationAdvice = 'Ventilate indoors during cleaner mid-afternoon hours.';
    commuteTips.push('Choose side streets away from diesel/bus corridors when walking.');
  } else if (effectiveLevel === 2) {
    maskAdvice = 'Recommended N95/KF94 mask for commutes > 20 minutes.';
    outdoorExercise = 'Shorten high-intensity runs; shift sprints indoors.';
    ventilationAdvice = 'Keep street-facing windows closed during peak traffic (8–10 AM, 6–9 PM).';
    commuteTips.push('Prefer enclosed transit with AC recirculation mode.');
  } else if (effectiveLevel === 3) {
    maskAdvice = 'Fit-tested N95/FFP2 respirator strongly advised outdoors.';
    outdoorExercise = 'Move all cardio & workouts indoors today.';
    ventilationAdvice = 'Seal windows and run indoor HEPA purifier (CADR matched to room).';
    commuteTips.push('Avoid two-wheeler/open-auto commutes during rush hours.');
  } else if (effectiveLevel >= 4) {
    maskAdvice = 'Mandatory N95/FFP2 mask for any unavoidable outdoor step.';
    outdoorExercise = 'Cancel all outdoor exertion; stick to light indoor stretching.';
    ventilationAdvice = 'Keep doors/windows tightly sealed; run HEPA continuously on high.';
    commuteTips.push('Switch to remote work/study if possible; keep rescue meds accessible.');
  } else {
    commuteTips.push('Great morning for walking or cycling!');
  }

  if (dominantPollutant) {
    commuteTips.push(
      `Primary driver: ${dominantPollutant.label} (${dominantPollutant.value.toFixed(1)} µg/m³, ${dominantPollutant.ratio}x WHO 24h limit).`
    );
  }
  if (profile.id === 'asthma') {
    commuteTips.push('Keep prescribed reliever inhaler within reach when stepping out.');
  }

  return {
    profile,
    baseCategory,
    effectiveCategory,
    escalated: shouldEscalate,
    riskLabel: effectiveCategory.label,
    maskAdvice,
    outdoorExercise,
    ventilationAdvice,
    commuteTips,
    dominantPollutant
  };
}

export function findBestOutdoorWindow(hourlyTimes = [], hourlyAqi = []) {
  const len = Math.min(hourlyTimes.length, hourlyAqi.length, 24);
  if (len < 3) {
    return null;
  }

  let bestAvg = Infinity;
  let bestIdx = 0;
  let peakVal = -Infinity;
  let peakIdx = 0;

  for (let i = 0; i < len; i++) {
    const val = Math.max(0, Number(hourlyAqi[i]) || 0);
    if (val > peakVal) {
      peakVal = val;
      peakIdx = i;
    }
    if (i <= len - 3) {
      const avg = (
        (Number(hourlyAqi[i]) || 0) +
        (Number(hourlyAqi[i + 1]) || 0) +
        (Number(hourlyAqi[i + 2]) || 0)
      ) / 3;
      if (avg < bestAvg) {
        bestAvg = avg;
        bestIdx = i;
      }
    }
  }

  const avgRounded = Math.round(bestAvg);
  return {
    startTime: hourlyTimes[bestIdx],
    endTime: hourlyTimes[Math.min(bestIdx + 2, len - 1)],
    avgAqi: avgRounded,
    category: getAqiCategory(avgRounded),
    peakTime: hourlyTimes[peakIdx],
    peakAqi: Math.round(peakVal)
  };
}

function formatHourShort(iso) {
  if (!iso) {
    return 'N/A';
  }
  const m = String(iso).match(/T(\d{2}:\d{2})/);
  return m ? m[1] : String(iso);
}

export function generateGroundedFallbackReply({
  question = '',
  city = 'your city',
  current = {},
  forecastSummary = null,
  profileId = 'general'
}) {
  const q = String(question || '').toLowerCase();
  const aqi = Math.round(Number(current?.us_aqi) || 0);
  const pm25 = Number(current?.pm2_5) || 0;
  const adv = buildHealthAdvisory(aqi, current, profileId);
  const windowStr = forecastSummary
    ? `${formatHourShort(forecastSummary.startTime)}–${formatHourShort(forecastSummary.endTime)} (avg AQI ${forecastSummary.avgAqi})`
    : 'next cooler afternoon slot';

  const lines = [
    `**${city} Live Snapshot:** US AQI **${aqi} (${adv.effectiveCategory.label})** for **${adv.profile.label}** · PM2.5 **${pm25.toFixed(1)} µg/m³** (${adv.dominantPollutant.label} is ${adv.dominantPollutant.ratio}x WHO safe limit).`
  ];

  if (/\b(run|jog|exercise|workout|gym|walk|park)\b/.test(q)) {
    lines.push(`• **Activity:** ${adv.outdoorExercise}`);
    lines.push(`• **Cleanest Window:** Target **${windowStr}** for lower exposure.`);
  } else if (/\b(mask|n95|commute|travel|school|office)\b/.test(q)) {
    lines.push(`• **Mask & Commute:** ${adv.maskAdvice}`);
    lines.push(`• **Travel Tip:** ${adv.commuteTips[0]}`);
  } else if (/\b(window|home|indoor|vent|fan|purifier)\b/.test(q)) {
    lines.push(`• **Indoor Ventilation:** ${adv.ventilationAdvice}`);
    lines.push(`• **Best Airing Window:** ${windowStr}.`);
  } else {
    lines.push(`• **Mask:** ${adv.maskAdvice}`);
    lines.push(`• **Outdoor Plan:** ${adv.outdoorExercise}`);
    lines.push(`• **Best 3h Window:** ${windowStr}.`);
  }

  return lines.join('\n');
}
