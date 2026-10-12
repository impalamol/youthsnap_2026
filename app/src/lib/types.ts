export interface Author {
  snapname: string;
  name: string;
  nickname: string | null;
  nativeName: string | null;
  avatarUrl: string | null;
  activityStatus: string;
}

export interface Me extends Author {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  dob: string;
  bio: string | null;
  isMinor: boolean;
}

export interface Profile extends Author {
  id: number;
  bio: string | null;
  joinedAt: string;
  followers: number;
  following: number;
  posts: number;
  isMe: boolean;
  isFollowing: boolean;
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

export interface Post {
  id: number;
  kind: 'text' | 'photo' | 'video' | 'link' | 'dare';
  body: string;
  title: string | null;
  mediaUrl: string | null;
  linkUrl: string | null;
  createdAt: string;
  author: Author;
  isAuthor: boolean;
  likes: number;
  dislikes: number | null;
  myReaction: -1 | 0 | 1;
  views: number | null;
  commentCount: number;
  likedByFollowing: string[];
  savedIn: string | null;
  controls: PostControls;
}

export interface Comment {
  id: number;
  parentId: number | null;
  body: string;
  isPrivate: boolean;
  createdAt: string;
  author: Author;
  isMine: boolean;
}

export interface Discussion {
  id: number;
  kind: 'general' | 'debate';
  topic: string;
  description: string;
  category: string;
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

export interface Notification {
  id: number;
  type: 'follow' | 'like' | 'comment' | 'reply' | 'discussion_reply' | string;
  entityId: number | null;
  read: boolean;
  createdAt: string;
  actor: Author;
}
