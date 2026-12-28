export interface Author {
  snapname: string;
  name: string;
  nickname: string | null;
  nativeName: string | null;
  avatarUrl: string | null;
  activityStatus: string;
  /** One of the people with the most followers and activity. */
  isStar?: boolean;
}

export type Gender = 'female' | 'male';

/** Creator and business accounts. Empty contact fields are not shown. */
export interface Professional {
  type: 'creator' | 'business';
  category: string;
  email: string;
  phone: string;
  website: string;
}

export interface Me extends Author {
  /** Of the last 24 hours, see MOODS. */
  mood: string | null;
  professional: Professional | null;
  id: number;
  gender: Gender | null;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  dob: string;
  bio: string | null;
  isMinor: boolean;
  isAdmin: boolean;
  isPrivate: boolean;
  hiddenWords: string[];
  coverUrls: string[];
  /** True until the first-login nickname question is answered or skipped. */
  askNickname: boolean;
  tagPermission: 'everyone' | 'following' | 'nobody';
  /** Groups of notifications turned off. */
  muted: NotificationGroup[];
}

export type NotificationGroup = 'likes' | 'comments' | 'follows' | 'tags' | 'invites' | 'challenges' | 'photos';

/** Post of the Day / Week / Month / Year, and ViralFire. */
export type AwardKind = 'day' | 'week' | 'month' | 'year' | 'viral';

export interface Profile extends Author {
  /** Of the last 24 hours, see MOODS. */
  mood: string | null;
  id: number;
  bio: string | null;
  joinedAt: string;
  /** Up to 4 cover photos. */
  coverUrls: string[];
  /** Miss / Mr. titles won, latest first. */
  crowns: { kind: ContestKind; category: ContestCategory; year: string }[];
  followers: number;
  following: number;
  posts: number;
  isMe: boolean;
  isFollowing: boolean;
  canMessage: boolean;
  isPrivate: boolean;
  /** False for a private account the viewer doesn't follow. */
  canSeePosts: boolean;
  /** Their posts stay out of your feeds. */
  isMuted: boolean;
  followRequested: boolean;
  professional: Professional | null;
  /** Best Buddy state: `received` means they asked and are waiting for your answer. */
  buddy: 'none' | 'sent' | 'received' | 'buddies';
}

export interface PostControls {
  views: boolean;
  dislike: boolean;
  comments: boolean;
  publicComments: boolean;
  privateComments: boolean;
  share: boolean;
  download: boolean;
}

export type ContestKind = 'nation' | 'world';
export type ContestCategory = 'miss' | 'mr';

export interface Contest {
  id: number;
  kind: ContestKind;
  task: string;
  startsAt: string;
  endsAt: string;
  live: boolean;
  /** During the first test. */
  prizesOff: boolean;
  prize: string | null;
  /** Who gives the prize. Always say that it is sponsored. */
  sponsor: string | null;
  /** The most photos somebody in it can add for the task. */
  maxPhotos: number;
  winners: { category: ContestCategory; photoUrl: string | null; user: Author }[];
}

export interface PostPhoto {
  url: string;
  /** width / height */
  aspect: number;
}

export interface PostTag {
  user: Author;
  /** Seen only by the post's author and the tagged person. */
  isPrivate: boolean;
  isMe?: boolean;
}

export interface TagGroup {
  id: number;
  name: string;
  members: Author[];
}

export interface Post {
  id: number;
  kind: 'text' | 'photo' | 'video' | 'link' | 'dare';
  body: string;
  title: string | null;
  /** The video, or the cover (first) photo. */
  mediaUrl: string | null;
  photos: PostPhoto[];
  linkUrl: string | null;
  linkPreview: { title: string; description: string } | null;
  tags: PostTag[];
  /** Length of a reel or a recording. */
  durationMs: number | null;
  /** Width / height of the video; null if it isn't known. */
  videoAspect: number | null;
  format: 'two_minute' | 'poem' | 'blog' | 'survey' | 'audio' | null;
  survey: Survey | null;
  /** SnapForU topic, see topics.ts. */
  topic: string | null;
  /** For a blog. In lists its `body` is only the beginning. */
  readMinutes: number | null;
  /** Set when the post is a challenge entry and the viewer may open that challenge. */
  challenge: { id: number; title: string } | null;
  createdAt: string;
  edited: boolean;
  pinned: boolean;
  /** Badges it won, biggest first. */
  awards: AwardKind[];
  archived: boolean;
  author: Author;
  /** Colour of the author's heart. Null when not given, or for a teen you don't follow. */
  authorGender: Gender | null;
  /** Of the last 24 hours, see MOODS. */
  authorMood: string | null;
  isAuthor: boolean;
  likes: number;
  dislikes: number | null;
  myReaction: -1 | 0 | 1;
  views: number | null;
  commentCount: number;
  /** Times it was sent in chats. */
  shareCount: number;
  reshareCount: number;
  reshared: boolean;
  /** Someone you follow who reshared it. */
  resharedBy: { snapname: string; at: string } | null;
  likedByFollowing: string[];
  savedIn: string | null;
  controls: PostControls;
}

/** A wish shown on one day of the year, e.g. Rose Day. */
export interface SpecialDay {
  id: number;
  /** MM-DD */
  day: string;
  emoji: string;
  title: string;
  message: string;
  bannerUrl: string | null;
  adultsOnly: boolean;
  active: boolean;
}

export interface Survey {
  /** `votes` is null until you may see the split: after voting, or when it has ended. */
  options: { id: number; label: string; votes: number | null }[];
  total: number;
  myVote: number | null;
  endsAt: string;
  ended: boolean;
}

export interface Comment {
  id: number;
  parentId: number | null;
  body: string;
  isPrivate: boolean;
  /** Caught by your hidden words; only told to the post's author. */
  hidden: boolean;
  createdAt: string;
  author: Author;
  isMine: boolean;
  likes: number;
  liked: boolean;
}

export interface Discussion {
  id: number;
  kind: 'general' | 'debate';
  topic: string;
  description: string;
  category: string;
  /** e.g. "Maharashtra" for the Region category. */
  categoryDetail: string;
  ageGroup: 'all' | '13-17' | '18-25' | '26+';
  invited: number;
  visibility: 'public' | 'followers';
  ended: boolean;
  createdAt: string;
  author: Author;
  isAuthor: boolean;
  replies: number;
  withCount: number;
  againstCount: number;
}

export interface DiscussionReply {
  id: number;
  stance: 'with' | 'against' | null;
  body: string;
  createdAt: string;
  votes: number;
  voted: boolean;
  author: Author;
}

export interface Challenge {
  id: number;
  title: string;
  description: string;
  hashtags: string[];
  type: 'video' | 'photo' | 'any';
  ageGroup: string;
  audience: 'public' | 'followers' | 'selected';
  mediaUrl: string | null;
  mediaType: 'image' | 'video' | null;
  isOfficial: boolean;
  createdAt: string;
  endsAt: string;
  ended: boolean;
  author: Author;
  isAuthor: boolean;
  entryCount: number;
  myEntryId: number | null;
  invited: boolean;
}

export interface Notification {
  id: number;
  type: 'follow' | 'like' | 'comment' | 'reply' | 'discussion_reply' | string;
  entityId: number | null;
  read: boolean;
  createdAt: string;
  actor: Author;
  /** The title, for reminders and meetings. */
  detail: string | null;
}

export interface MessageReaction {
  emoji: string;
  isMine: boolean;
}

export interface ChatMessage {
  id: number;
  replyTo: { id: number; body: string; isMine: boolean } | null;
  kind: 'text' | 'photo' | 'post' | 'voice' | 'unsent';
  body: string;
  mediaUrl: string | null;
  /** Voice messages only. */
  durationMs: number | null;
  /** The shared post; null when it was removed or the viewer may not see it. */
  post: { id: number; kind: Post['kind']; title: string | null; body: string; coverUrl: string | null; author: Author } | null;
  createdAt: string;
  isMine: boolean;
}

export interface ConversationSummary {
  id: number;
  with: Author;
  lastMessage: { body: string; isMine: boolean; createdAt: string };
  unread: number;
}

/** Text or a sticker on a story. x and y (its centre) are fractions of a 9:16 frame. */
export interface StoryOverlay {
  kind: 'text' | 'sticker';
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
}

export interface Story {
  id: number;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  overlays: StoryOverlay[];
  durationMs: number;
  createdAt: string;
  expiresAt: string;
  allowLikes: boolean;
  allowComments: boolean;
  isAuthor: boolean;
  seen: boolean;
  liked: boolean;
  viewCount: number | null;
  likeCount: number | null;
  replyCount: number | null;
}

export interface StoryTrayItem {
  user: Author;
  isMe: boolean;
  hasUnseen: boolean;
  latestAt: string;
}

export interface Reminder {
  id: number;
  kind: 'meeting' | 'life_event';
  title: string;
  category: '' | 'Birthday' | 'Anniversary' | 'Other';
  withWhom: string;
  location: string;
  message: string;
  /** Epoch ms. Yearly events show their next date. */
  eventAt: number;
  remindAt: number;
  yearly: boolean;
  isOwner: boolean;
  owner: Author;
  people: Author[];
}

/** All amounts in paise. */
export interface WalletEntry {
  id: number;
  kind: 'gift' | 'reward' | 'withdrawal' | 'returned';
  amount: number;
  note: string | null;
  createdAt: string;
  from: Author | null;
}
export interface Wallet {
  balance: number;
  gifts: number;
  rewards: number;
  /** The last people who sent money. */
  people: Author[];
  last: WalletEntry | null;
  waiting: { payout: number; to: string; createdAt: string } | null;
  isAdult: boolean;
  /** During the first test nobody can take money out. */
  withdrawalsOff: boolean;
  rules: { feePercent: number; gstPercent: number; min: number; max: number };
}
