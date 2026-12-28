import { clips } from './names';

/**
 * About, rules and legal pages. The privacy policy and terms describe what the app really does today, but they
 * are DRAFTS: a lawyer has to check them, and the [brackets] have to be filled in, before launch.
 */
export interface InfoPage {
  title: string;
  draft?: boolean;
  intro: string;
  sections: { heading: string; text: string }[];
}

export const INFO_PAGES = {
  about: {
    title: 'About YouthSnap',
    intro: 'YouthSnap is a social app made in India for young people everywhere. Share moments, share happiness ✨',
    sections: [
      { heading: 'What you can do', text: 'Post photos, ' + clips + ', blogs and poems, share SnapStories, take part in challenges and debates, and talk to friends in Telepathy. Write in any language you like.' },
      { heading: 'Made for everyone from 13', text: 'Accounts of people aged 13 to 17 start private and have extra protection: adults they don’t follow can’t message them, and photos and voice messages aren’t sent between teens and adults.' },
    ],
  },
  rules: {
    title: 'Community rules',
    intro: 'YouthSnap should feel safe for a 13-year-old and fun for everyone. These rules hold for posts, stories, comments, discussions and chats.',
    sections: [
      { heading: 'Be kind', text: 'No bullying, threats, hate or humiliation because of caste, religion, language, region, gender, disability, looks or anything else. In debates, go for the idea and not the person.' },
      { heading: 'Keep young people safe', text: 'Nothing sexual involving anyone under 18, ever. Don’t ask for private photos, and don’t push anybody to meet you or to move to another app.' },
      { heading: 'Nothing dangerous', text: 'No nudity, extreme violence, drugs or weapons for sale, and no dares or challenges that can hurt someone. Don’t encourage self-harm.' },
      { heading: 'Be yourself', text: 'Don’t pretend to be another person, don’t spread news you know is false, and don’t run scams or spam.' },
      { heading: 'Post what is yours', text: 'Share only photos, videos, music and writing that you made or may use. Ask before you post a photo of someone else.' },
      { heading: 'If someone breaks the rules', text: 'Use Report in the menu of a post, comment, story or profile. The person isn’t told who reported them. You can also block them at any time.' },
      { heading: 'If you are in danger or feel very low', text: 'Call 112 for emergencies in India, or Childline on 1098 if you are under 18. Tele-MANAS on 14416 is free and open day and night for anyone who needs to talk.' },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    draft: true,
    intro: 'What YouthSnap knows about you, why, and what you can do about it.',
    sections: [
      { heading: 'Who we are', text: 'YouthSnap is run by [company name], [address], India. Questions about your data: [privacy email].' },
      { heading: 'What you give us', text: 'Your name, Snapname, email, mobile number, date of birth, gender if you want to say it, and password (stored scrambled, so we can’t read it). Then whatever you add: profile details, posts, stories, comments, chats, reminders and reports.' },
      { heading: 'What we record as you use the app', text: 'Whom you follow or block, what you like, save and share, your last viewed posts, how many short videos you watch a day (kept for a week), and when you logged in. We use your network address for a short time to stop password guessing. We don’t track your location.' },
      { heading: 'Photos and videos', text: 'We take the hidden details out of the photos and MP4 or MOV videos you upload, such as the place where they were taken and the model of your phone. What can be seen in the picture itself stays.' },
      { heading: 'What we use it for', text: 'To run the app: show your posts to the people you chose, send codes and notifications, suggest people, give awards, and keep everyone safe. We don’t show ads and we don’t sell your data.' },
      { heading: 'Who sees it', text: 'Public posts can be seen by everyone on YouthSnap. A private account is seen only by followers you accept. Your email, mobile number and date of birth aren’t shown on your profile. If you gave your gender, people who see your posts see it as the colour of a heart; under 18, only your followers do. We also use companies that store data and send codes for us: [list of providers]. We give data to the authorities only when the law requires it.' },
      { heading: 'Telepathy', text: 'Chats are visible to the people in them. They aren’t end-to-end encrypted, so don’t send passwords or bank details.' },
      { heading: 'Ages 13 to 17', text: 'You must be 13 or older. Accounts under 18 start private and have limits on messages and tagging. [Parental consent as required by the Digital Personal Data Protection Act, 2023: to be decided.]' },
      { heading: 'Your choices', text: 'You can change your details, make your account private, choose who may tag you, and mute notifications. Deleting your account in “Safety and account” removes your profile, posts, comments and chats right away and can’t be undone. [Backup period.]' },
      { heading: 'Complaints', text: 'Grievance Officer: [name, email, phone]. We acknowledge complaints within [24 hours] and resolve them within [15 days].' },
      { heading: 'Changes', text: 'If this policy changes in a way that matters, we tell you in the app before it starts. Last updated: [date].' },
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    draft: true,
    intro: 'The agreement between you and [company name], which runs YouthSnap.',
    sections: [
      { heading: 'Your account', text: 'You must be 13 or older and give your real date of birth. If you are under 18, a parent or guardian must agree to these terms. Keep your password to yourself; you are responsible for what happens in your account.' },
      { heading: 'Your posts stay yours', text: 'You own what you post. You allow us to store it, show it and resize it inside YouthSnap, only to run the app. That ends when you delete the post or your account.' },
      { heading: 'What you may not do', text: 'Follow the Community rules. Don’t break the law, collect other people’s data, attack the service, or use bots to like, follow or post.' },
      { heading: 'What we may do', text: 'We can remove content or suspend accounts that break the rules or the law. We tell you why, unless the law stops us, and you can ask us to look again: [appeals contact].' },
      { heading: 'Credits, gems and badges', text: 'They are for fun. They aren’t money, can’t be bought, sold or exchanged for money, and may change.' },
      { heading: 'Copyright', text: 'If someone posted your work without permission, write to [copyright contact] with a link to the post and proof that it is yours.' },
      { heading: 'The service', text: 'YouthSnap is free. We work to keep it running, but can’t promise it is always available or free of mistakes. [Limits of liability: for the lawyer.]' },
      { heading: 'Law', text: 'Indian law applies. Courts of [city]. Last updated: [date].' },
    ],
  },
  licences: {
    title: 'Open-source licences',
    intro: 'YouthSnap is built with free software. Thank you to everyone who makes it.',
    sections: [
      { heading: 'SIL Open Font License 1.1', text: 'Roboto, © 2011 The Roboto Project Authors (github.com/googlefonts/roboto-classic). Full text: openfontlicense.org' },
      { heading: 'MIT licence', text: 'React and React Native (Meta Platforms, Inc.), Expo (650 Industries, Inc.), Phosphor Icons (Phosphor Icons), React Native Reanimated, Worklets, Screens and SVG (Software Mansion), React Native Safe Area Context, Date Time Picker.' },
      {
        heading: 'The MIT licence',
        text: 'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
      },
    ],
  },
} satisfies Record<string, InfoPage>;

export type InfoPageName = keyof typeof INFO_PAGES;

export const FAQ: { q: string; a: string }[] = [
  { q: 'How do I make my account private?', a: 'Me → Edit profile → Private account. Only followers you accept will see your posts and stories.' },
  { q: 'How do I stop someone from bothering me?', a: 'Open their profile, tap the menu and choose Block. They can’t see you, message you or comment any more, and they aren’t told. You can also hide comments with certain words under Safety and account.' },
  { q: 'Why can’t I message someone?', a: 'People under 18 get messages only from people they follow. One of you may also have blocked the other.' },
  { q: 'How long do SnapStories stay?', a: '24 hours. Add a story to a highlight to keep it on your profile.' },
  { q: 'What is Speak in Poetry?', a: 'A post of at least two lines, like a sher or a charoli. People answer it in poetry too.' },
  { q: 'How do I earn credits and gems?', a: 'By posting photos, videos and blogs and by joining challenges. Me → settings → Achievements shows how many you have.' },
  { q: 'What does SnapTimer do?', a: 'It reminds you to take a break after the time you choose.' },
  { q: 'I forgot my password', a: 'On the login screen, tap Forgot password. We send you a code to set a new one.' },
  { q: 'How do I delete my account?', a: 'Me → settings → Safety and account → Delete account. Everything is removed right away and can’t be brought back.' },
];
