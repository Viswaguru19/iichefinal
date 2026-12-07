-- Interview questions for each wing, kept in the order they were written.

INSERT INTO public.hiring_questions (committee_id, prompt, created_at)
SELECT c.id, q.prompt, now() + (q.n * interval '1 millisecond')
FROM (
  VALUES
    (1, 'Public Relations and Human Resources Wing', 'Describe your experience in outreach, sponsorship, team management, or student coordination. What was your specific contribution and what was the outcome?'),
    (2, 'Public Relations and Human Resources Wing', 'How would you run next year''s recruitment, from application form to onboarding?'),
    (3, 'Public Relations and Human Resources Wing', 'Tell us about a time you had to persuade or negotiate with someone (a sponsor, speaker, or team member). What approach did you take?'),
    (4, 'Public Relations and Human Resources Wing', 'Scenario: Two team members in the chapter are in a conflict that is affecting a project deadline. How would you handle it, step by step?'),
    (5, 'Public Relations and Human Resources Wing', 'Mini-task: Draft a short (150-word) outreach message to an industry professional inviting them as a guest speaker.'),
    (6, 'Public Relations and Human Resources Wing', 'Scenario: A sponsor offers funds but wants conditions the chapter hasn''t approved. What do you do?'),
    (7, 'Public Relations and Human Resources Wing', 'Scenario: Two students want to work with the same faculty member, who has only one slot. How do you decide?'),
    (8, 'Public Relations and Human Resources Wing', 'How would you keep members motivated and engaged throughout the year, especially after the initial excitement of recruitment fades?'),
    (9, 'Public Relations and Human Resources Wing', 'What strategies would you use to build lasting relationships with alumni, industry bodies, and other student chapters?'),

    (10, 'Research and Development Wing', 'How would you build and maintain a database of faculty research areas and connect students to faculty?'),
    (11, 'Research and Development Wing', 'How would you get first- and second-year students with no research experience involved?'),
    (12, 'Research and Development Wing', 'Mini-task: Propose one student-level research or design project (500 words max) that our chapter could run this year. Include the problem statement, objectives, methodology, and expected outcomes.'),
    (13, 'Research and Development Wing', 'Which tools or software are you familiar with (e.g., Aspen Plus, MATLAB, Python, COMSOL, ChemCAD)? Describe one problem you solved using them.'),
    (14, 'Research and Development Wing', 'How would you encourage first- and second-year students with little research exposure to get involved in technical work?'),
    (15, 'Research and Development Wing', 'How would you structure a technical competition, paper presentation, or workshop so that it adds real learning value and not just participation certificates?'),

    (16, 'Event and Logistics Wing', 'List the events you have organised or been part of, with their scale. What exactly did you manage?'),
    (17, 'Event and Logistics Wing', 'Tell us about an event where something went wrong. What happened, how did you respond, and what did you change afterwards?'),
    (18, 'Event and Logistics Wing', 'Mini-task: You are planning a 2-day technical fest with 300 participants and a budget of ₹50,000. Outline your planning timeline, key logistics (venue, registration, volunteers, equipment), and a rough budget split.'),
    (19, 'Event and Logistics Wing', 'Scenario: On the event day, your chief guest is delayed by 90 minutes and the projector has failed. What do you do?'),
    (20, 'Event and Logistics Wing', 'Scenario: Registrations are far lower than expected a week before the event. What do you do?'),
    (21, 'Event and Logistics Wing', 'How do you coordinate with other wings (Multimedia, PR, Web, Documentation) to ensure smooth execution?'),
    (22, 'Event and Logistics Wing', 'What makes an event memorable for participants, and what is one unique event idea you would bring to IIChE SC?'),

    (23, 'K-12 and Industrial Relations Wing', 'Describe any experience you have in teaching, mentoring, school outreach, or industry interaction (visits, internships, corporate communication).'),
    (24, 'K-12 and Industrial Relations Wing', 'The SOP needs two industry talks and two school outreach activities every year. How would you plan the year?'),
    (25, 'K-12 and Industrial Relations Wing', 'Mini-task: Design a 30-minute hands-on activity to introduce Class 8-10 students to chemical engineering using simple, safe, low-cost materials.'),
    (26, 'K-12 and Industrial Relations Wing', 'How would you identify and approach schools for outreach programmes, and how would you measure whether the programme was effective?'),
    (27, 'K-12 and Industrial Relations Wing', 'Mini-task: Outline a plan to bring 3-5 industries into association with our chapter (plant visits, talks, internships, sponsorship). Which industries would you target and why?'),
    (28, 'K-12 and Industrial Relations Wing', 'How would you explain the relevance of chemical engineering to a school student and to an industry professional? How would the pitch differ?'),
    (29, 'K-12 and Industrial Relations Wing', 'What long-term initiative could we build that benefits both school students and industry partners?'),

    (30, 'Documentation and Communications Wing', 'Describe your experience with report writing, minutes-taking, newsletters, or formal communication. Attach one writing sample.'),
    (31, 'Documentation and Communications Wing', 'The SOP needs event reports to the President within 24 hours. How would you make sure this happens every time?'),
    (32, 'Documentation and Communications Wing', 'How do you ensure accuracy, consistency, and good record-keeping when multiple people are contributing to documents?'),
    (33, 'Documentation and Communications Wing', 'Mini-task: Write a 150-word press note or event report for a workshop on "Process Safety in the Chemical Industry" (you can create the details).'),
    (34, 'Documentation and Communications Wing', 'Mini-task: Draft a formal email to a faculty advisor requesting permission and venue approval for an event, with a clear subject line and structure.'),
    (35, 'Documentation and Communications Wing', 'Scenario: A member submits an event report 2 days past the deadline and it is poorly written. How do you handle it while keeping the relationship intact?'),
    (36, 'Documentation and Communications Wing', 'Scenario: You need an MC script for tomorrow''s event but the schedule keeps changing. What do you do?'),
    (37, 'Documentation and Communications Wing', 'How would you build a documentation system (folder structure, templates, archives) that future committees can easily use?'),

    (38, 'Web Development Wing', 'Which languages, frameworks, and tools do you work with (HTML/CSS/JS, React, Node, WordPress, Git, Figma, etc.)? Share links to your GitHub, portfolio, or live projects.'),
    (39, 'Web Development Wing', 'How would you manage a team with different skill levels, and stop the website depending on one person?'),
    (40, 'Web Development Wing', 'By observing our current website, what are your inputs in developing changes to the website?'),
    (41, 'Web Development Wing', 'Mini-task: Outline the structure of a new IIChE SC website (pages, features, navigation). What would you prioritise for the first release?'),
    (42, 'Web Development Wing', 'Mini-task: Our event registration form is receiving duplicate entries and slow load times. How would you diagnose and fix it?'),
    (43, 'Web Development Wing', 'How do you approach responsiveness, accessibility, SEO, and security (e.g., protecting registration data)?'),
    (44, 'Web Development Wing', 'Scenario: A former member still has admin access. What do you do?'),
    (45, 'Web Development Wing', 'How would you document and structure the codebase so that a successor can maintain it after you leave?')
) AS q(n, committee_name, prompt)
JOIN public.committees c
  ON c.name = q.committee_name
 AND c.type = 'regular'
 AND c.active = true
WHERE NOT EXISTS (
  SELECT 1
  FROM public.hiring_questions existing
  WHERE existing.committee_id = c.id
    AND existing.prompt = q.prompt
);
