import { describe, expect, it } from 'vitest';
import {
  parseBulkParticipantLines,
  participantSecondaryText,
  buildAttendanceReportCsv,
  FORM_REGISTRATION_GROUP,
  ON_SPOT_REGISTRATION_GROUP,
  summarizeEventParticipantCounts,
  participantMatchesGroupFilter,
  attendanceSlotMismatch,
} from '@/lib/event-participant-groups';
import { dummyCheckInPayload, outlookAddressList, participantCampusOutlookEmail, participantCheckInPayload, participantMailFromRosterField, participantMatchesLookup, remainingEmailsAfterSend, resolveParticipantSendEmail } from '@/lib/event-participant-qr';
import { buildEventParticipantEmail, draftParticipantInviteMessage } from '@/lib/event-participant-email-builder';

describe('parseBulkParticipantLines', () => {
  it('parses name-only lines and CSV with emails', () => {
    const rows = parseBulkParticipantLines('Rahul\nPriya,priya@amrita.edu', '1st years');
    expect(rows).toEqual([
      { name: 'Rahul', email: '', group: '1st years' },
      { name: 'Priya', email: 'priya@amrita.edu', group: '1st years' },
    ]);
  });

  it('keeps a roll number as the second field', () => {
    const rows = parseBulkParticipantLines('viswaguru,cb.en.u4che24063');
    expect(rows).toEqual([{ name: 'viswaguru', email: 'cb.en.u4che24063', group: '' }]);
    expect(participantSecondaryText(rows[0].email)).toBe('cb.en.u4che24063');
    expect(participantSecondaryText('')).toBe('');
  });

  it('splits a one-line paste of name,roll pairs', () => {
    const rows = parseBulkParticipantLines(
      '```text Abhishek Alfred Raj M,CB.EN.U4CHE26102 Alvin Ani Kuriakose,CB.EN.U4CHE26103```',
    );
    expect(rows).toEqual([
      { name: 'Abhishek Alfred Raj M', email: 'CB.EN.U4CHE26102', group: '' },
      { name: 'Alvin Ani Kuriakose', email: 'CB.EN.U4CHE26103', group: '' },
    ]);
  });

  it('parses Excel TSV and a header row', () => {
    const rows = parseBulkParticipantLines('Name\tEmail\nAsha\tasha@amrita.edu');
    expect(rows).toEqual([{ name: 'Asha', email: 'asha@amrita.edu', group: '' }]);
  });

  it('maps SL No, Roll No, Name regardless of column order', () => {
    const rows = parseBulkParticipantLines(
      [
        ',,',
        'SL No,Roll No,Name',
        '1,CB.EN.U4CHE26101,Adwin A',
        '2,CB.EN.U4CHE26102,Akshara Ravikumar',
      ].join('\n'),
      'CHE A',
    );
    expect(rows).toEqual([
      { name: 'Adwin A', email: 'CB.EN.U4CHE26101', group: 'CHE A' },
      { name: 'Akshara Ravikumar', email: 'CB.EN.U4CHE26102', group: 'CHE A' },
    ]);
  });
});

describe('summarizeEventParticipantCounts', () => {
  it('shows slot counts and a total, and only a total when there are no slots', () => {
    const counts = summarizeEventParticipantCounts(
      [
        { event_id: 'ielts', participant_group: '11 am to 1 pm' },
        { event_id: 'ielts', participant_group: '11 am to 1 pm' },
        { event_id: 'ielts', participant_group: '2 pm to 4 pm' },
        { event_id: 'plain', participant_group: FORM_REGISTRATION_GROUP },
        { event_id: 'plain', participant_group: null },
      ],
      [
        { event_id: 'ielts', name: '11 am to 1 pm', sort_order: 0 },
        { event_id: 'ielts', name: '2 pm to 4 pm', sort_order: 1 },
        { event_id: 'ielts', name: FORM_REGISTRATION_GROUP, sort_order: 2 },
      ],
    );
    expect(counts.ielts).toEqual({
      total: 3,
      slots: [
        { name: '11 am to 1 pm', count: 2 },
        { name: '2 pm to 4 pm', count: 1 },
      ],
    });
    expect(counts.plain).toEqual({ total: 2, slots: [] });
  });
});

describe('participantMatchesGroupFilter', () => {
  it('keeps form registrants under Registered through form even when they also have a slot', () => {
    const person = {
      participant_group: '11 am to 1 pm',
      registration_source: 'advance',
    };
    expect(participantMatchesGroupFilter(person, '11 am to 1 pm')).toBe(true);
    expect(participantMatchesGroupFilter(person, FORM_REGISTRATION_GROUP)).toBe(true);
    expect(participantMatchesGroupFilter(person, '2 pm to 4 pm')).toBe(false);
  });
});

describe('attendanceSlotMismatch', () => {
  it('flags a scan from another slot and accepts the selected slot', () => {
    const afternoon = { participant_group: '2 pm to 4 pm', registration_source: 'advance' };
    expect(attendanceSlotMismatch(afternoon, '11 am to 1 pm')).toEqual({
      mismatch: true,
      theirSlot: '2 pm to 4 pm',
    });
    expect(attendanceSlotMismatch(afternoon, '2 pm to 4 pm').mismatch).toBe(false);
    expect(attendanceSlotMismatch(afternoon, 'all').mismatch).toBe(false);
  });
});

describe('buildAttendanceReportCsv', () => {
  const people = [
    {
      participant_name: 'Asha',
      participant_email: 'CB.EN.1',
      participant_group: 'CHE A',
      registration_source: 'bulk_import',
      attendance_status: 'present',
    },
    {
      participant_name: 'Rahul',
      participant_email: 'CB.EN.2',
      participant_group: 'CHE A',
      registration_source: 'bulk_import',
      attendance_status: 'registered',
    },
    {
      participant_name: 'Form Student',
      participant_email: 'form@amrita.edu',
      participant_group: null,
      registration_source: 'advance',
      attendance_status: null,
    },
    {
      participant_name: 'Walk In',
      participant_email: '',
      participant_group: null,
      registration_source: 'on_site',
      attendance_status: 'present',
    },
  ];

  it('puts unmarked people as absent and group names as section headings', () => {
    const csv = buildAttendanceReportCsv(people, ['CHE A'], false);
    expect(csv).toContain('"CHE A"');
    expect(csv).toContain(`"${FORM_REGISTRATION_GROUP}"`);
    expect(csv).toContain(`"${ON_SPOT_REGISTRATION_GROUP}"`);
    expect(csv).toContain('"Walk In","","Present"');
    expect(csv).toContain('"Asha","CB.EN.1","Present"');
    expect(csv).toContain('"Rahul","CB.EN.2","Absent"');
    expect(csv).not.toMatch(/^Serial,Name,Email,Group,/m);
  });

  it('can add group as a column instead', () => {
    const csv = buildAttendanceReportCsv(people, ['CHE A'], true);
    expect(csv.startsWith('Serial,Name,Email,Group,Attendance,Marked At')).toBe(true);
    expect(csv).toContain('"Form Student","form@amrita.edu","Registered through form","Absent"');
    expect(csv).toContain('"Walk In","","On-spot registration","Present"');
  });
});

describe('participantMailFromRosterField', () => {
  it('builds Amrita student email from a roll number', () => {
    expect(participantMailFromRosterField('CB.EN.U4CHE26101')).toBe(
      'CB.EN.U4CHE26101@cb.students.amrita.edu',
    );
  });

  it('keeps a real email as-is', () => {
    expect(participantMailFromRosterField('Priya@amrita.edu')).toBe('priya@amrita.edu');
  });
});

describe('resolveParticipantSendEmail', () => {
  it('uses a stored email when present', () => {
    expect(resolveParticipantSendEmail({ participant_email: 'priya@amrita.edu' })).toEqual({
      email: 'priya@amrita.edu',
      fromRoll: false,
    });
  });

  it('falls back to campus mail from roll number', () => {
    expect(resolveParticipantSendEmail({ participant_email: 'CB.EN.U4CHE26101' })).toEqual({
      email: 'cb.en.u4che26101@cb.students.amrita.edu',
      fromRoll: true,
    });
  });

  it('uses the form email when it differs from the stored address', () => {
    expect(
      resolveParticipantSendEmail({
        participant_email: 'old@amrita.edu',
        form_data: { 'Email id': 'form.student@gmail.com' },
      }),
    ).toEqual({ email: 'form.student@gmail.com', fromRoll: false });
  });

  it('uses an email from form data when the roster field is a roll', () => {
    expect(
      resolveParticipantSendEmail({
        participant_email: 'CB.EN.U4CHE26101',
        form_data: { Email: 'form.student@amrita.edu' },
      }),
    ).toEqual({ email: 'form.student@amrita.edu', fromRoll: false });
  });
});

describe('participantCampusOutlookEmail', () => {
  it('builds campus mail from a roll number', () => {
    expect(participantCampusOutlookEmail({ participant_email: 'CB.EN.U4CHE26101' })).toBe(
      'cb.en.u4che26101@cb.students.amrita.edu',
    );
  });

  it('uses a roll from form data when the roster field is a personal email', () => {
    expect(
      participantCampusOutlookEmail({
        participant_email: 'priya@gmail.com',
        form_data: { 'Roll No': 'CB.EN.U4CHE26102' },
      }),
    ).toBe('cb.en.u4che26102@cb.students.amrita.edu');
  });

  it('joins unique addresses with Outlook semicolons', () => {
    expect(
      outlookAddressList([
        'cb.en.u4che26101@cb.students.amrita.edu',
        'CB.EN.U4CHE26101@cb.students.amrita.edu',
        'cb.en.u4che26102@cb.students.amrita.edu',
      ]),
    ).toBe(
      'cb.en.u4che26101@cb.students.amrita.edu; cb.en.u4che26102@cb.students.amrita.edu',
    );
  });
});

describe('remainingEmailsAfterSend', () => {
  it('infers remaining as everyone after the delivered count when no failed list was saved', () => {
    const people = Array.from({ length: 5 }, (_, i) => ({
      id: String(i + 1),
      created_at: `2026-10-22T10:5${i}:00.000Z`,
      participant_email: `CB.EN.U4CHE2610${i + 1}`,
    }));
    expect(remainingEmailsAfterSend({ participants: people, deliveredCount: 3 })).toEqual({
      inferred: true,
      emails: [
        'cb.en.u4che26104@cb.students.amrita.edu',
        'cb.en.u4che26105@cb.students.amrita.edu',
      ],
    });
  });
});

describe('participantMatchesLookup', () => {
  it('matches a campus roll query to the roster field', () => {
    expect(
      participantMatchesLookup({ participant_email: 'CB.EN.U4CHE26101' }, 'cb.en.u4che26101'),
    ).toBe(true);
  });
});

describe('draftParticipantInviteMessage', () => {
  it('personalizes an invite with optional extra points', () => {
    const draft = draftParticipantInviteMessage({
      eventTitle: 'ACE Orientation',
      extraNotes: 'Bring your ID card.',
    });
    expect(draft).toContain('Hi {{name}},');
    expect(draft).toContain('We invite you to ACE Orientation.');
    expect(draftParticipantInviteMessage({ eventTitle: 'ACE Orientation', location: 'Amriteshwari Hall' })).toContain(
      'Venue: Amriteshwari Hall',
    );
    expect(draft).toContain('Bring your ID card.');
    expect(draft).toContain('Use this QR code for attendance');
    expect(
      draftParticipantInviteMessage({
        eventTitle: 'ACE Orientation',
        qrPageUrl: 'https://example.com/e/1/my-qr',
      }),
    ).toContain('https://example.com/e/1/my-qr');
  });

  it('embeds poster and QR by https URL and has no View event button', () => {
    const html = buildEventParticipantEmail({
      event: { id: 'e1', title: 'ACE Orientation' },
      subject: 'Invite',
      bodyHtml: '<p>Hello</p>',
      posterUrl: 'https://example.com/poster.png',
      checkInQrDataUrl: 'https://example.com/qr.png',
    });
    expect(html).toContain('https://example.com/poster.png');
    expect(html).toContain('https://example.com/qr.png');
    expect(html.toLowerCase()).not.toContain('view event');
  });
});

describe('dummyCheckInPayload', () => {
  it('builds a preview QR that is not a real participant', () => {
    const payload = dummyCheckInPayload('e1');
    expect(payload.dummy).toBe(true);
    expect(payload.participant_id).toBe('preview');
    expect(payload.event_id).toBe('e1');
  });
});

describe('participantCheckInPayload', () => {
  it('reuses stored qr_data when it has a participant id', () => {
    const payload = participantCheckInPayload(
      {
        id: 'p1',
        qr_data: JSON.stringify({ participant_id: 'p1', event_id: 'e1' }),
      },
      'e1',
    );
    expect(payload.participant_id).toBe('p1');
  });
});
