import {
  Bell, UserPlus, UserRound, FolderPlus, Layers, BadgeCheck, MessagesSquare,
  MessageCircle, Reply, ArrowBigUp, Mail, Flag, ShieldCheck, Gavel, TrendingUp, Clock,
} from 'lucide-react'

const categories: Record<string, [typeof Bell, string]> = {
  registration: [UserPlus, 'Registrations'], account: [UserRound, 'Account updates'],
  submission: [FolderPlus, 'Submissions'], project: [Layers, 'Published projects'],
  review: [BadgeCheck, 'Project reviews'], discussion: [MessagesSquare, 'Discussions'],
  comment: [MessageCircle, 'Comments'], reply: [Reply, 'Replies'], upvote: [ArrowBigUp, 'Upvotes'],
  message: [Mail, 'Private messages'], report: [Flag, 'Reports'], moderation: [ShieldCheck, 'Moderation'],
  auction: [Gavel, 'New auctions'], bid: [TrendingUp, 'Bids'], outbid: [TrendingUp, 'Outbid alerts'],
  closing: [Clock, 'Auction closures'],
}
export function noticeType(kind: string): [typeof Bell, string] {
  return categories[kind] ?? [Bell, 'Updates']
}
