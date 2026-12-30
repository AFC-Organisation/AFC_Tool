// ─── Extended Analytics Utils ─────────────────────────────────────────────────
// Add these exports to your existing analyticsUtils.ts

import type { AnalyticsEvent } from '../hooks/useAnalytics';
import type { Registration } from '../types/event';
import {
  answerKey,
  channelLabel,
  facultyLabel,
  institutionLabel,
  programLabel,
  studyYearLabel,
} from './audience';
import { brusselsParts, daysBeforeEvent, registrationMoment } from './registrations';

/** Aantal verschillende events per e-mailadres (dubbele rijen binnen één event tellen één keer). */
function countEventsPerEmail(
  events: AnalyticsEvent[],
  include: (reg: Registration) => boolean = () => true,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ev of events) {
    const emails = new Set<string>();
    for (const reg of ev.registrations ?? []) {
      const email = reg.email?.toLowerCase().trim();
      if (email && include(reg)) emails.add(email);
    }
    for (const email of emails) counts[email] = (counts[email] ?? 0) + 1;
  }
  return counts;
}

/**
 * Groepeert inschrijvingen per antwoord. Schrijfwijzen die enkel verschillen in
 * hoofdletters, accenten of leestekens horen samen; de vaakst gebruikte wordt het label.
 */
function groupByAnswer(
  events: AnalyticsEvent[],
  getLabel: (reg: Registration) => string,
): { label: string; regs: Registration[] }[] {
  const groups = new Map<string, { spellings: Map<string, number>; regs: Registration[] }>();
  for (const reg of events.flatMap((e) => e.registrations ?? [])) {
    const label = getLabel(reg);
    const key = answerKey(label);
    if (!key) continue;
    const group = groups.get(key) ?? { spellings: new Map<string, number>(), regs: [] };
    group.spellings.set(label, (group.spellings.get(label) ?? 0) + 1);
    group.regs.push(reg);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ spellings, regs }) => ({
      label: [...spellings].sort((a, b) => b[1] - a[1])[0][0],
      regs,
    }))
    .sort((a, b) => b.regs.length - a.regs.length);
}

/** Verdeling over de ingevulde antwoorden; lege waarden tellen niet mee in het percentage. */
function distribution(
  events: AnalyticsEvent[],
  getLabel: (reg: Registration) => string,
): DistributionItem[] {
  const groups = groupByAnswer(events, getLabel);
  const total = groups.reduce((sum, g) => sum + g.regs.length, 0);
  return groups.map(({ label, regs }) => ({
    label,
    count: regs.length,
    percentage: Math.round((regs.length / total) * 100),
  }));
}

// ─── Loyalty / Event Count Distribution ───────────────────────────────────────

export interface LoyaltyBucket {
  label: string;
  count: number;       // number of unique people
  percentage: number;
  emoji: string;
  description: string;
}

export interface LoyaltyData {
  buckets: LoyaltyBucket[];
  superfans: { name: string; email: string; eventCount: number }[];
  totalUnique: number;
  avgEventsPerPerson: number;
  maxEventsOnePersonAttended: number;
}

export function computeLoyaltyData(events: AnalyticsEvent[]): LoyaltyData {
  const allRegs = events.flatMap((e) => e.registrations ?? []);

  // Group by email
  const emailToCount = countEventsPerEmail(events);
  const emailToName: Record<string, string> = {};

  for (const reg of allRegs) {
    if (!reg.email) continue;
    const email = reg.email.toLowerCase().trim();
    if (!emailToName[email] && reg.naam) {
      emailToName[email] = reg.naam;
    }
  }

  const counts = Object.values(emailToCount);
  const totalUnique = counts.length;
  const sum = counts.reduce((a, b) => a + b, 0);
  const avgEventsPerPerson = totalUnique > 0 ? Math.round((sum / totalUnique) * 10) / 10 : 0;
  const maxEventsOnePersonAttended = counts.length > 0 ? Math.max(...counts) : 0;

  // Build buckets
  const bucketDef = [
    { min: 1, max: 1, label: '1 event',    emoji: '👋', description: 'Eenmalige bezoeker' },
    { min: 2, max: 2, label: '2 events',   emoji: '🔄', description: 'Terugkerende bezoeker' },
    { min: 3, max: 3, label: '3 events',   emoji: '⭐', description: 'Trouwe bezoeker' },
    { min: 4, max: 5, label: '4–5 events', emoji: '🔥', description: 'Superfan in wording' },
    { min: 6, max: 999, label: '6+ events', emoji: '🏆', description: 'Absolute loyalist' },
  ];

  const buckets: LoyaltyBucket[] = bucketDef.map(({ min, max, label, emoji, description }) => {
    const count = counts.filter((c) => c >= min && c <= max).length;
    return {
      label,
      count,
      percentage: totalUnique > 0 ? Math.round((count / totalUnique) * 100) : 0,
      emoji,
      description,
    };
  });

  // Superfans: top 10 by event count
  const superfans = Object.entries(emailToCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([email, eventCount]) => ({
      name: emailToName[email] ?? email,
      email,
      eventCount,
    }));

  return { buckets, superfans, totalUnique, avgEventsPerPerson, maxEventsOnePersonAttended };
}

// ─── Registration Timing ──────────────────────────────────────────────────────

export interface TimingData {
  byHourOfDay: { hour: number; label: string; count: number }[];
  byDayOfWeek: { day: number; label: string; count: number }[];
  byDaysBeforeEvent: { label: string; count: number }[];
  /** null zolang van geen enkele inschrijving het tijdstip bekend is */
  peakHour: number | null;
  peakDay: string | null;
  totalCount: number;          // alle inschrijvingen
  withTimeCount: number;       // waarvan het exacte tijdstip bekend is
  lastMinuteCount: number;     // registered ≤ 1 day before
  lastMinutePct: number;
  sameWeekCount: number;
  earlyBirdCount: number;      // > 14 days before
  earlyBirdPct: number;
}
export interface DaysBeforeBucket {
  daysBefore: number | string; // getal, of '22+' voor alles daarboven
  count: number;
}

export function computeDaysBeforeDistribution(events: AnalyticsEvent[]): DaysBeforeBucket[] {
  const buckets = new Map<number, number>();
  const OVERFLOW_THRESHOLD = 21;

  for (const event of events) {
    for (const reg of event.registrations ?? []) {
      const daysBefore = daysBeforeEvent(reg, event.event_datum);
      if (daysBefore === null || daysBefore < 0) continue;

      const key = Math.min(daysBefore, OVERFLOW_THRESHOLD + 1);
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
  }

  // Fill in every day from 0 to OVERFLOW_THRESHOLD, even if count is 0
  const result: DaysBeforeBucket[] = [];
  for (let day = 0; day <= OVERFLOW_THRESHOLD; day++) {
    result.push({ daysBefore: day, count: buckets.get(day) ?? 0 });
  }
  // Overflow bucket (only include if it has data, or always — your call)
  result.push({
    daysBefore: `${OVERFLOW_THRESHOLD + 1}+`,
    count: buckets.get(OVERFLOW_THRESHOLD + 1) ?? 0,
  });

  return result;
}
export function computeTimingData(events: AnalyticsEvent[]): TimingData {
  const allRegs = events.flatMap((e) => e.registrations ?? []);

  const hourCounts = Array(24).fill(0);
  const dayCounts = Array(7).fill(0);
  let withTimeCount = 0;
  const dayLabels = ['Zondag', 'Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag', 'Zaterdag'];

  for (const reg of allRegs) {
    const moment = registrationMoment(reg);
    if (!moment) continue;
    const { hour, weekday } = brusselsParts(moment);
    hourCounts[hour]++;
    dayCounts[weekday]++;
    withTimeCount++;
  }

  const byHourOfDay = hourCounts.map((count, hour) => ({
    hour,
    label: `${hour.toString().padStart(2, '0')}u`,
    count,
  }));

  const byDayOfWeek = dayCounts.map((count, day) => ({
    day,
    label: dayLabels[day],
    count,
  }));

  // Zonder tijdstippen is er geen piek (anders zou dit "0u" en "Zondag" worden).
  const peakHour = withTimeCount > 0 ? hourCounts.indexOf(Math.max(...hourCounts)) : null;
  const peakDay = withTimeCount > 0 ? dayLabels[dayCounts.indexOf(Math.max(...dayCounts))] : null;

  // Days-before buckets
  const bucketDef = [
    { label: 'Zelfde dag',     min: 0,  max: 0 },
    { label: '1 dag voor',     min: 1,  max: 1 },
    { label: '2–3 dagen voor', min: 2,  max: 3 },
    { label: '4–7 dagen voor', min: 4,  max: 7 },
    { label: '1–2 weken voor', min: 8,  max: 14 },
    { label: '2–4 weken voor', min: 15, max: 28 },
    { label: '1+ maand voor',  min: 29, max: 9999 },
  ];

  const daysBeforeValues: number[] = [];
  for (const ev of events) {
    for (const reg of ev.registrations ?? []) {
      const diff = daysBeforeEvent(reg, ev.event_datum);
      if (diff !== null && diff >= 0) daysBeforeValues.push(diff);
    }
  }

  const byDaysBeforeEvent = bucketDef.map(({ label, min, max }) => ({
    label,
    count: daysBeforeValues.filter((d) => d >= min && d <= max).length,
  }));

  const lastMinuteCount = daysBeforeValues.filter((d) => d <= 1).length;
  const lastMinutePct = daysBeforeValues.length > 0 ? Math.round((lastMinuteCount / daysBeforeValues.length) * 100) : 0;
  const sameWeekCount = daysBeforeValues.filter((d) => d <= 7).length;
  const earlyBirdCount = daysBeforeValues.filter((d) => d > 14).length;
  const earlyBirdPct = daysBeforeValues.length > 0 ? Math.round((earlyBirdCount / daysBeforeValues.length) * 100) : 0;

  return {
    byHourOfDay,
    byDayOfWeek,
    byDaysBeforeEvent,
    peakHour,
    peakDay,
    totalCount: allRegs.length,
    withTimeCount,
    lastMinuteCount,
    lastMinutePct,
    sameWeekCount,
    earlyBirdCount,
    earlyBirdPct,
  };
}

// ─── Unique Attendees & Growth ─────────────────────────────────────────────────

export interface UniqueAttendeesData {
  totalUnique: number;
  totalRegistrations: number;
  duplicateRate: number; // % of registrations that are repeat visitors
  newVsReturning: { label: string; count: number; percentage: number }[];
  cumulativeUniqueOverEvents: { event: string; cumulative: number; newThisEvent: number }[];
}

export function computeUniqueAttendeesData(events: AnalyticsEvent[]): UniqueAttendeesData {
  const sortedEvents = [...events].sort((a, b) => {
    if (!a.event_datum || !b.event_datum) return 0;
    return new Date(a.event_datum).getTime() - new Date(b.event_datum).getTime();
  });

  const seenEmails = new Set<string>();
  const cumulativeUniqueOverEvents: { event: string; cumulative: number; newThisEvent: number }[] = [];

  for (const ev of sortedEvents) {
    const evEmails = new Set(
      (ev.registrations ?? []).map((r) => r.email?.toLowerCase().trim()).filter(Boolean)
    );
    const newCount = [...evEmails].filter((e) => e && !seenEmails.has(e)).length;
    evEmails.forEach((e) => e && seenEmails.add(e));
    cumulativeUniqueOverEvents.push({
      event: ev.titel.length > 25 ? ev.titel.slice(0, 22) + '…' : ev.titel,
      cumulative: seenEmails.size,
      newThisEvent: newCount,
    });
  }

  const allRegs = events.flatMap((e) => e.registrations ?? []);
  const totalRegistrations = allRegs.length;

  const emailCounts = countEventsPerEmail(events);

  const totalUnique = Object.keys(emailCounts).length;
  const returningRegs = Object.values(emailCounts).filter((c) => c > 1).reduce((sum, c) => sum + c - 1, 0);
  const duplicateRate = totalRegistrations > 0 ? Math.round((returningRegs / totalRegistrations) * 100) : 0;

  const returningPeople = Object.values(emailCounts).filter((c) => c > 1).length;
  const newPeople = totalUnique - returningPeople;

  const newVsReturning = [
    { label: 'Nieuwe deelnemer', count: newPeople, percentage: totalUnique > 0 ? Math.round((newPeople / totalUnique) * 100) : 0 },
    { label: 'Terugkerend', count: returningPeople, percentage: totalUnique > 0 ? Math.round((returningPeople / totalUnique) * 100) : 0 },
  ];

  return { totalUnique, totalRegistrations, duplicateRate, newVsReturning, cumulativeUniqueOverEvents };
}

// ─── Fun Facts ─────────────────────────────────────────────────────────────────

export interface FunFact {
  id: string;
  emoji: string;
  title: string;
  value: string;
  detail: string;
  color: 'orange' | 'blue' | 'green' | 'purple' | 'pink';
}

export function computeFunFacts(events: AnalyticsEvent[], loyaltyData: LoyaltyData, timingData: TimingData): FunFact[] {
  const facts: FunFact[] = [];

  // Most loyal person
  if (loyaltyData.superfans.length > 0) {
    const top = loyaltyData.superfans[0];
    facts.push({
      id: 'superfan',
      emoji: '🏆',
      title: 'Grootste superfan',
      value: top.name || top.email,
      detail: `schreef zich in voor ${top.eventCount} van de ${events.length} evenementen`,
      color: 'orange',
    });
  }

  // Piekmoment: enkel als er tijdstippen bekend zijn
  const { peakHour, peakDay } = timingData;
  if (peakHour !== null && peakDay !== null) {
    const dayPart =
      peakHour < 6 ? "'s nachts" : peakHour < 12 ? "'s ochtends" : peakHour < 18 ? "'s middags" : "'s avonds";
    facts.push({
      id: 'peak-hour',
      emoji: '🕐',
      title: 'Populairste inschrijfmoment',
      value: `${peakHour}u ${dayPart}`,
      detail: `De meeste mensen schrijven zich in tussen ${peakHour}u en ${peakHour + 1}u`,
      color: 'blue',
    });
    facts.push({
      id: 'peak-day',
      emoji: '📅',
      title: 'Populairste inschrijfdag',
      value: peakDay,
      detail: `Op ${peakDay.toLowerCase()} zijn de meeste inschrijvingen binnengekomen`,
      color: 'green',
    });
  }

  // Last minute people
  if (timingData.lastMinuteCount > 0) {
    facts.push({
      id: 'lastminute',
      emoji: '⚡',
      title: 'Last-minute inschrijvers',
      value: `${timingData.lastMinuteCount} personen`,
      detail: `${timingData.lastMinutePct}% schreef zich in op de dag zelf of de dag ervoor`,
      color: 'pink',
    });
  }

  // Early birds
  if (timingData.earlyBirdCount > 0) {
    facts.push({
      id: 'earlybird',
      emoji: '🐦',
      title: 'Early birds',
      value: `${timingData.earlyBirdCount} personen`,
      detail: `${timingData.earlyBirdPct}% schreef zich meer dan 2 weken op voorhand in`,
      color: 'green',
    });
  }

  // Most popular study program
  const topStudy = computeStudyProgramDistribution(events, 1)[0];
  if (topStudy) {
    facts.push({
      id: 'top-study',
      emoji: '📚',
      title: 'Populairste opleiding',
      value: topStudy.label.length > 30 ? topStudy.label.slice(0, 27) + '…' : topStudy.label,
      detail: `${topStudy.count} inschrijvingen vanuit deze richting`,
      color: 'purple',
    });
  }

  // Loyalty rate
  if (loyaltyData.totalUnique > 0) {
    const loyalPct = Math.round(((loyaltyData.totalUnique - (loyaltyData.buckets[0]?.count ?? 0)) / loyaltyData.totalUnique) * 100);
    facts.push({
      id: 'loyalty',
      emoji: '❤️',
      title: 'Loyaliteitsgraad',
      value: `${loyalPct}%`,
      detail: `van alle unieke bezoekers schreef zich in voor meer dan 1 evenement`,
      color: 'pink',
    });
  }

  return facts;
}

// ─── Email Domain Distribution ────────────────────────────────────────────────

export interface EmailDomainData {
  label: string;
  count: number;
  percentage: number;
  isUniversity: boolean;
}

export function computeEmailDomains(events: AnalyticsEvent[]): EmailDomainData[] {
  const allRegs = events.flatMap((e) => e.registrations ?? []);
  const domainCounts: Record<string, number> = {};

  for (const reg of allRegs) {
    if (!reg.email) continue;
    const parts = reg.email.toLowerCase().split('@');
    if (parts.length < 2) continue;
    const domain = parts[1].trim();
    domainCounts[domain] = (domainCounts[domain] ?? 0) + 1;
  }

  const total = allRegs.filter((r) => r.email).length;
  const UNIVERSITY_DOMAINS = ['ugent.be', 'kuleuven.be', 'vub.be', 'uantwerpen.be', 'uhasselt.be', 'uliege.be', 'ulb.be', 'uclouvain.be'];

  return Object.entries(domainCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([label, count]) => ({
      label,
      count,
      percentage: total > 0 ? Math.round((count / total) * 100) : 0,
      isUniversity: UNIVERSITY_DOMAINS.some((u) => label.includes(u)),
    }));
    
}

export interface EventCheckInData {
  titel: string;
  registrations: number;
  checkedIn: number;
  checkInRate: number;
  type: string;
}

export interface DistributionItem {
  label: string;
  count: number;
  percentage: number;
}

export function computeFacultyDistribution(
  events: AnalyticsEvent[],
  topN = 10
): DistributionItem[] {
  return distribution(events, (r) => facultyLabel(r.faculteit, r.instelling)).slice(0, topN);
}

export function computeInstitutionDistribution(
  events: AnalyticsEvent[],
  topN = 10
): DistributionItem[] {
  return distribution(events, (r) => institutionLabel(r.instelling)).slice(0, topN);
}


export function computeHowFoundDistribution(
  events: AnalyticsEvent[]
): DistributionItem[] {
  return distribution(events, (r) => channelLabel(r.hoe_gevonden));
}


export function computeKPIs(events: AnalyticsEvent[]): KPIData {
  const allRegs: Registration[] = events.flatMap((e) => e.registrations ?? []);
  const totalRegistrations = allRegs.length;
  const totalCheckedIn = allRegs.filter((r) => r.checked_in).length;

  const eventsWithCapacity = events.filter(
    (e) => e.max_deelnemers != null && e.max_deelnemers > 0
  );
  const totalCapacity = eventsWithCapacity.reduce(
    (sum, e) => sum + (e.max_deelnemers ?? 0),
    0
  );
  const regsForCapacityEvents = eventsWithCapacity.reduce(
    (sum, e) => sum + (e.registrations?.length ?? 0),
    0
  );

  const faculties = computeFacultyDistribution(events, Infinity);

  return {
    totalRegistrations,
    totalEvents: events.length,
    totalCheckedIn,
    checkInRate:
      totalRegistrations > 0
        ? Math.round((totalCheckedIn / totalRegistrations) * 100)
        : 0,
    avgRegistrationsPerEvent:
      events.length > 0 ? Math.round(totalRegistrations / events.length) : 0,
    capacityUtilization:
      eventsWithCapacity.length > 0 && totalCapacity > 0
        ? Math.round((regsForCapacityEvents / totalCapacity) * 100)
        : null,
    totalWithFaculty: faculties.reduce((sum, f) => sum + f.count, 0),
    uniqueFaculties: faculties.length,
  };
}

export interface KPIData {
  totalRegistrations: number;
  totalEvents: number;
  totalCheckedIn: number;
  checkInRate: number;
  avgRegistrationsPerEvent: number;
  capacityUtilization: number | null; // null if no max_deelnemers set
  totalWithFaculty: number;
  uniqueFaculties: number;
}


const STUDIEJAAR_ORDER = [
  'Graduaat',
  'Bachelor 1',
  'Bachelor 2',
  'Bachelor 3',
  'Schakelprogramma',
  'Master 1',
  'Master 2',
  'Postgraduaat',
  'Doctoraat',
  'Andere',
  'Geen student',
];

export function computeStudyYearDistribution(
  events: AnalyticsEvent[]
): DistributionItem[] {
  const items = distribution(events, (r) => studyYearLabel(r.studiejaar));

  // Sort by predefined order where possible, others alphabetically
  return items.sort((a, b) => {
    const ai = STUDIEJAAR_ORDER.indexOf(a.label);
    const bi = STUDIEJAAR_ORDER.indexOf(b.label);
    if (ai === -1 && bi === -1) return a.label.localeCompare(b.label);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

// ─── Registration Source Distribution ────────────────────────────────────────

export function computeSourceDistribution(
  events: AnalyticsEvent[]
): DistributionItem[] {
  const allRegs = events.flatMap((e) => e.registrations ?? []);
  const counts: Record<string, number> = {};

  const BRON_LABELS: Record<string, string> = {
    afc_ticket: 'AFC Ticketing',
    tally: 'Tally',
    ticket_tailor: 'Ticket Tailor',
    manueel: 'Manueel',
  };

  for (const reg of allRegs) {
    const key = BRON_LABELS[reg.bron] ?? reg.bron ?? 'Onbekend';
    counts[key] = (counts[key] ?? 0) + 1;
  }

  const total = allRegs.length;
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => ({
      label,
      count,
      percentage: total > 0 ? Math.round((count / total) * 100) : 0,
    }));
}

// ─── Check-In Rate Per Event ──────────────────────────────────────────────────

export interface EventCheckInData {
  titel: string;
  registrations: number;
  checkedIn: number;
  checkInRate: number;
  type: string;
}

export function computeEventCheckInRates(
  events: AnalyticsEvent[]
): EventCheckInData[] {
  return events
    .map((e) => {
      const regs = e.registrations ?? [];
      const checkedIn = regs.filter((r) => r.checked_in).length;
      return {
        titel:
          e.titel.length > 30 ? e.titel.slice(0, 27) + '…' : e.titel,
        registrations: regs.length,
        checkedIn,
        checkInRate:
          regs.length > 0 ? Math.round((checkedIn / regs.length) * 100) : 0,
        type: e.type,
      };
    })
    .sort((a, b) => b.checkInRate - a.checkInRate);
}

// ─── Strategic Insights ───────────────────────────────────────────────────────

export interface StrategicInsight {
  id: string;
  type: 'positive' | 'warning' | 'info' | 'opportunity';
  title: string;
  description: string;
  metric?: string;
}

export function generateInsights(
  events: AnalyticsEvent[],
  kpis: KPIData
): StrategicInsight[] {
  const insights: StrategicInsight[] = [];

  if (events.length === 0) return insights;

  // Check-in rate insight
  if (kpis.checkInRate >= 75) {
    insights.push({
      id: 'checkin-high',
      type: 'positive',
      title: 'Hoge opkomst',
      description: `${kpis.checkInRate}% van de ingeschreven deelnemers verscheen effectief. Dit wijst op sterk engagement en relevante topics.`,
      metric: `${kpis.checkInRate}% check-in`,
    });
  } else if (kpis.checkInRate < 50 && kpis.checkInRate > 0) {
    insights.push({
      id: 'checkin-low',
      type: 'warning',
      title: 'Lage opkomst vs. inschrijvingen',
      description: `Slechts ${kpis.checkInRate}% verscheen na inschrijving. Overweeg herinneringsmails of een wachtlijstsysteem om no-shows te reduceren.`,
      metric: `${kpis.checkInRate}% check-in`,
    });
  }

  // Capacity utilization
  if (kpis.capacityUtilization != null) {
    if (kpis.capacityUtilization >= 90) {
      insights.push({
        id: 'capacity-full',
        type: 'opportunity',
        title: 'Capaciteit bijna vol',
        description: `De evenementen bereiken gemiddeld ${kpis.capacityUtilization}% bezetting. Overweeg grotere locaties of extra editie's om vraag op te vangen.`,
        metric: `${kpis.capacityUtilization}% bezetting`,
      });
    } else if (kpis.capacityUtilization < 60) {
      insights.push({
        id: 'capacity-low',
        type: 'warning',
        title: 'Lage capaciteitsbenutting',
        description: `Gemiddeld wordt slechts ${kpis.capacityUtilization}% van de capaciteit benut. Investeer in betere promotie of pas de locatiegrootte aan.`,
        metric: `${kpis.capacityUtilization}% bezetting`,
      });
    }
  }

  // Top faculty
  const facultyDist = computeFacultyDistribution(events, 1);
  if (facultyDist.length > 0) {
    insights.push({
      id: 'top-faculty',
      type: 'info',
      title: `Populairste faculteit: ${facultyDist[0].label}`,
      description: `${facultyDist[0].percentage}% van de deelnemers met gekende faculteit komt uit ${facultyDist[0].label}. Versterk de band via gerichte communicatie. Analyseer ook ondervertegenwoordigde faculteiten voor groeikansen.`,
      metric: `${facultyDist[0].percentage}% van gekende faculteiten`,
    });
  }

  // How found
  const howFoundDist = computeHowFoundDistribution(events);
  if (howFoundDist.length > 0) {
    const top = howFoundDist[0];
    insights.push({
      id: 'top-channel',
      type: 'positive',
      title: `Sterkste kanaal: ${top.label}`,
      description: `${top.percentage}% van wie dit invulde, vond ons via ${top.label}. Verhoog de investeringen in dit kanaal en test nieuwe kanalen voor diversificatie.`,
      metric: `${top.percentage}% van de antwoorden`,
    });
  }

  // Study year insight
  const studyYearDist = computeStudyYearDistribution(events);
  if (studyYearDist.length > 0) {
    const masterCount = studyYearDist
      .filter((d) => d.label.toLowerCase().includes('master'))
      .reduce((sum, d) => sum + d.count, 0);
    const bachelorCount = studyYearDist
      .filter((d) => d.label.toLowerCase().includes('bachelor'))
      .reduce((sum, d) => sum + d.count, 0);
    const total = studyYearDist.reduce((sum, d) => sum + d.count, 0);

    if (total > 0) {
      const masterPct = Math.round((masterCount / total) * 100);
      const bachelorPct = Math.round((bachelorCount / total) * 100);

      if (masterPct > bachelorPct) {
        insights.push({
          id: 'studiejaar-masters',
          type: 'info',
          title: 'Masterstudenten domineren',
          description: `${masterPct}% van de deelnemers met gekend studiejaar is masterstudent vs. ${bachelorPct}% bachelor. Inhoud en timing afstemmen op mastertraject biedt kansen.`,
          metric: `${masterPct}% masters`,
        });
      } else if (bachelorPct > masterPct) {
        insights.push({
          id: 'studiejaar-bachelors',
          type: 'info',
          title: 'Bachelorstudenten domineren',
          description: `${bachelorPct}% van de deelnemers met gekend studiejaar is bachelorstudent. Introductiegerichte content en workshops sluiten goed aan op deze doelgroep.`,
          metric: `${bachelorPct}% bachelors`,
        });
      }
    }
  }

  // Events with high variance in check-in rates
  const checkInRates = computeEventCheckInRates(events).map((e) => e.checkInRate);
  if (checkInRates.length >= 3) {
    const max = Math.max(...checkInRates);
    const min = Math.min(...checkInRates);
    if (max - min > 40) {
      insights.push({
        id: 'variance-high',
        type: 'opportunity',
        title: 'Grote variatie in opkomst per evenement',
        description: `De opkomst varieert van ${min}% tot ${max}%. Analyseer welke factoren (topic, dag, locatie) de beste opkomst verklaren om succesvolle elementen te repliceren.`,
        metric: `${min}–${max}% range`,
      });
    }
  }

  return insights;
}


export function computeStudyProgramDistribution(
  events: AnalyticsEvent[],
  topN = 20
): DistributionItem[] {
  return distribution(events, (r) => programLabel(r.study_program)).slice(0, topN);
}


// ─── 1. Retention Funnel ──────────────────────────────────────────────────────
// Shows: Registered → Checked in → Returned (attended 2+ events)

export interface RetentionFunnelData {
  stages: { label: string; count: number; percentage: number; color: string }[];
  dropOffRegistrationToCheckIn: number;
  dropOffCheckInToReturn: number;
}

export function computeRetentionFunnel(events: AnalyticsEvent[]): RetentionFunnelData {
  // Elke trap telt unieke personen (e-mailadressen), zodat ze vergelijkbaar zijn.
  const registered = Object.keys(countEventsPerEmail(events)).length;
  const attendedPerPerson = Object.values(countEventsPerEmail(events, (r) => r.checked_in));
  const attended = attendedPerPerson.length;
  const returned = attendedPerPerson.filter((count) => count >= 2).length;
  const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

  return {
    stages: [
      { label: 'Ingeschreven personen',      count: registered, percentage: registered > 0 ? 100 : 0,  color: '#bfdbfe' },
      { label: 'Minstens 1 keer aanwezig',   count: attended,   percentage: pct(attended, registered), color: '#ed6425' },
      { label: 'Minstens 2 keer aanwezig',   count: returned,   percentage: pct(returned, registered), color: '#041c3a' },
    ],
    dropOffRegistrationToCheckIn: registered > 0 ? 100 - pct(attended, registered) : 0,
    dropOffCheckInToReturn: attended > 0 ? 100 - pct(returned, attended) : 0,
  };
}

// ─── 2. Event Success Score ───────────────────────────────────────────────────
// Composite score per event: check-in rate (50%) + capacity utilization (30%) + absolute registrations normalized (20%)
// Useful for identifying which event formats/topics work best.

export interface EventSuccessScore {
  titel: string;
  type: string;
  score: number;          // 0–100
  checkInRate: number;
  capacityPct: number | null;
  registrations: number;
  grade: 'excellent' | 'good' | 'average' | 'low';
}

export function computeEventSuccessScores(events: AnalyticsEvent[]): EventSuccessScore[] {
  if (events.length === 0) return [];

  const maxRegs = Math.max(...events.map((e) => e.registrations?.length ?? 0));

  return events
    .map((e) => {
      const regs = e.registrations ?? [];
      const checkedIn = regs.filter((r) => r.checked_in).length;
      const checkInRate = regs.length > 0 ? Math.round((checkedIn / regs.length) * 100) : 0;
      const capacityPct =
        e.max_deelnemers && e.max_deelnemers > 0
          ? Math.min(100, Math.round((regs.length / e.max_deelnemers) * 100))
          : null;
      const regScore = maxRegs > 0 ? Math.round((regs.length / maxRegs) * 100) : 0;

      const score =
        checkInRate * 0.5 +
        (capacityPct ?? regScore) * 0.3 +
        regScore * 0.2;

      const roundedScore = Math.round(score);
      const grade: EventSuccessScore['grade'] =
        roundedScore >= 75 ? 'excellent' :
        roundedScore >= 55 ? 'good' :
        roundedScore >= 35 ? 'average' : 'low';

      return {
        titel: e.titel.length > 30 ? e.titel.slice(0, 27) + '…' : e.titel,
        type: e.type,
        score: roundedScore,
        checkInRate,
        capacityPct,
        registrations: regs.length,
        grade,
      };
    })
    .sort((a, b) => b.score - a.score);
}

// ─── 3. Channel Effectiveness ─────────────────────────────────────────────────
// Cross-tabs hoe_gevonden with check-in rate — reveals which discovery channels
// produce the most committed attendees (not just registrations).

export interface ChannelEffectivenessData {
  channel: string;
  registrations: number;
  checkedIn: number;
  checkInRate: number;
  shareOfRegistrations: number;
}

export function computeChannelEffectiveness(events: AnalyticsEvent[]): ChannelEffectivenessData[] {
  const groups = groupByAnswer(events, (r) => channelLabel(r.hoe_gevonden));
  const total = groups.reduce((sum, g) => sum + g.regs.length, 0);

  return groups.map(({ label, regs }) => {
    const checkedIn = regs.filter((r) => r.checked_in).length;
    return {
      channel: label,
      registrations: regs.length,
      checkedIn,
      checkInRate: Math.round((checkedIn / regs.length) * 100),
      shareOfRegistrations: Math.round((regs.length / total) * 100),
    };
  });
}
