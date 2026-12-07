import { CHAPTER_NAME } from '@/lib/chapter';

export type RosterPerson = { name: string; position: string };
export type RosterWing = { name: string; people: RosterPerson[] };
export type RosterBearer = { name: string; role: string };

const POSITION_RANK: Record<string, number> = { head: 0, co_head: 1, member: 2 };

export function positionLabel(position: string): string {
  if (position === 'head') return 'Head';
  if (position === 'co_head') return 'Co-Head';
  return 'Member';
}

export function sortWingPeople(people: RosterPerson[]): RosterPerson[] {
  return [...people].sort((a, b) => {
    const rank = (POSITION_RANK[a.position] ?? 9) - (POSITION_RANK[b.position] ?? 9);
    if (rank !== 0) return rank;
    return a.name.localeCompare(b.name);
  });
}

export async function wingRosterPdf(input: { bearers: RosterBearer[]; wings: RosterWing[] }): Promise<Buffer> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = width - margin * 2;
  let y = margin;

  const need = (space: number) => {
    if (y + space <= height - margin) return;
    doc.addPage();
    y = margin;
  };

  const line = (text: string, size: number, style: 'normal' | 'bold' = 'normal') => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(15, 23, 42);
    const parts = doc.splitTextToSize(text, maxWidth) as string[];
    for (const part of parts) {
      need(size + 6);
      doc.text(part, margin, y);
      y += size + 4;
    }
  };

  line(CHAPTER_NAME, 16, 'bold');
  line('Wing members and office bearers', 12, 'bold');
  y += 8;
  line('Office bearers', 13, 'bold');
  if (input.bearers.length === 0) {
    line('None listed.', 11);
  } else {
    for (const bearer of input.bearers) {
      line(`${bearer.name} — ${bearer.role}`, 11);
    }
  }

  for (const wing of input.wings) {
    y += 10;
    line(wing.name, 13, 'bold');
    const people = sortWingPeople(wing.people);
    if (people.length === 0) {
      line('No members yet.', 11);
      continue;
    }
    for (const person of people) {
      line(`${person.name} — ${positionLabel(person.position)}`, 11);
    }
  }

  return Buffer.from(doc.output('arraybuffer'));
}
