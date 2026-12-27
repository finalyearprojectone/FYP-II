import Link from 'next/link'
import { CommitmentText, CommunicationPolicy, SellerTerms } from '../components/auctions/terms-text'
import { EVIDENCE_BYTES, EVIDENCE_IMAGES, MIN_STARTING_BID, TERMS_VERSION } from '../utils/auctions'

// Every statement describes what the platform does today. When a feature changes, change the text and TERMS_VERSION.
const SECTIONS: [id: string, title: string, body: React.ReactNode][] = [
  ['accounts', 'Accounts, sign-in and security', (
    <>
      <p>
        You need an account to list a project, bid, write messages, post, comment, vote, report or use the AI features. You register with
        your name, an email address, a password and one role, and confirm the address with a 6-digit code sent by email.
      </p>
      <p>
        Give accurate details, keep your password and codes to yourself, and do not let others use your account. You are
        responsible for what is done with it. A sign-in lasts up to 7 days; sign out on shared devices. Resetting your
        password by email ends all earlier sign-ins.
      </p>
    </>
  )],
  ['roles', 'Roles, responsibilities and profiles', (
    <>
      <ul>
        <li><strong>Students</strong> list projects and can sell them normally or by auction.</li>
        <li><strong>Buyers</strong> look for projects, contact sellers and place bids. Only buyers can bid.</li>
        <li><strong>Community members</strong> share real-world challenges.</li>
        <li><strong>Administrators</strong> review projects, reports and accounts. Nobody can register as one.</li>
      </ul>
      <p>
        Your name, photo, biography and role are visible to others. Keep them truthful. Your email address is not shown on
        your public profile; administrators can see it.
      </p>
    </>
  )],
  ['projects', 'Listing projects', (
    <>
      <p>
        List only a project that you own or are allowed to sell. New projects and every change to one are reviewed by an
        administrator, and the project is not public until it is approved. An administrator can reject a project and
        give a reason. Approval is not a check of ownership, quality or legality.
      </p>
      <p>
        You can edit or delete your project yourself, except while it has bids in an unfinished auction, while a deal
        reserves or locks it, or after it is sold. A project with an auction result or a cancellation of an auction with
        bids on record can no longer be deleted.
      </p>
    </>
  )],
  ['content', 'Descriptions, files and intellectual property', (
    <>
      <p>
        You keep the rights in what you upload. You allow Foundry to store it, process it and show it to others as far as
        the platform needs to. Images are converted when you upload them.
      </p>
      <p>
        Images are public with the listing. For each document you choose whether it is public or private. Do not upload
        passwords, confidential data or material that belongs to somebody else. Linked demos, videos and repositories are
        outside Foundry, which does not control them.
      </p>
      <p>
        Foundry does not transfer ownership or licences. Buyer and seller agree on what is sold, including source code and
        rights, and should write it down in their Foundry chat.
      </p>
    </>
  )],
  ['marketplace', 'Normal buying and selling', (
    <>
      <p>
        A project is a normal marketplace listing unless its seller starts an auction for it. The expected price is a
        guide, not a binding offer. A normal sale never marks a project as Sold Out.
      </p>
      <p>
        <strong>Unlisting.</strong> A seller can unlist an approved project at any time, for example after a normal sale, unless it is in an
        auction, a deal or a review. Buyers can then no longer find or open it. Unlisted does not mean Sold Out: the project
        and its records are kept, and it can be listed again after an administrator approves it.
      </p>
      <p>
        Foundry helps buyers and sellers find each other and talk. It is not a party to their agreement and does not
        guarantee that a transaction takes place, or the quality, delivery or legality of a project.
      </p>
      <p>
        Foundry does not process payments, hold money, charge commission or give refunds. Buyer and seller arrange payment
        and handover directly and are responsible for them.
      </p>
      <ul>
        <li><strong>Sellers</strong> describe the project truthfully, name known limits, answer buyers and hand over what was agreed.</li>
        <li><strong>Buyers</strong> check the project and the seller before they pay, ask questions early and keep their commitments.</li>
      </ul>
    </>
  )],
  ['discovery', 'Search, filters and AI recommendations', (
    <>
      <p>
        Search and filters use the information sellers provide. AI matches and the AI Assistant suggest approved projects
        for the needs you describe. Scores and explanations are suggestions, not advice, a valuation or a guarantee. When
        the AI service is unavailable, simple keyword matching may be used instead.
      </p>
      <p>
        Requests, assistant chats and voice input for the assistant are sent to an external AI provider (Groq) to produce
        the answer. Do not include confidential or sensitive information.
      </p>
    </>
  )],
  ['auctions', 'Auctions and bidding', (
    <>
      <p>
        Only the owner of an approved project can auction it, one auction at a time, with a starting price of at
        least {MIN_STARTING_BID}. Amounts are in PKR.
      </p>
      <h3>Seller</h3>
      <SellerTerms />
      <h3>Buyer</h3>
      <CommitmentText />
      <p>
        The first bid must be at least the starting price, and every later bid must be higher than the highest one. You
        cannot withdraw a bid. The names of bidders, their bids and the result are public.
      </p>
    </>
  )],
  ['cancellation', 'Cancelling an auction', (
    <>
      <p>
        A seller can cancel an auction without bids, and start it again before its end date. Once there is a bid, the seller must give a
        reason and an administrator approves or rejects the request. Administrators can also cancel an auction themselves, with a
        recorded reason.
      </p>
      <p>
        An approved cancellation is final and nobody wins. If the auction ends before a request is decided, the request
        expires and the result stands. The bids, the reason and the decision are kept.
      </p>
    </>
  )],
  ['deal', 'Deal Lock, failed deals and Sold Out', (
    <>
      <p>
        <strong>Result.</strong> When an auction ends, the highest eligible bidder wins and the project is reserved. The winner has
        48 hours to confirm or decline, and the deal should be completed within 7 days of the auction result.
      </p>
      <p>
        <strong>Declined or no response.</strong> If the winner declines, or does not respond within the 48 hours, the project is not
        sold and no Deal Lock exists. The seller gets it back at once, publicly listed, and can keep it for normal sale or start a
        new auction. The seller can still report the buyer.
      </p>
      <p>
        <strong>Deal Lock.</strong> When the winner confirms, the project is closed to other buyers and the public. Only the seller,
        the winner and administrators can open it, and the seller cannot edit, relist or auction it. A Deal Lock is not a
        completed sale.
      </p>
      <p>
        <strong>Failed deal.</strong> If the winner confirms and does not complete the deal, the seller can report them. The project
        stays closed until an administrator releases it. Its seller then decides whether to offer it for normal sale or in a new auction.
      </p>
      <p>
        <strong>Sold Out.</strong> A project becomes Sold Out only when the seller records that payment and handover of an auction
        deal are finished. This is permanent. Its page is then open only to its seller and
        Foundry administrators, and it cannot be listed or auctioned again.
      </p>
      <p>Every auction, its bids and its result stay in the public auction history.</p>
    </>
  )],
  ['communication', 'Messages and voice messages', (
    <>
      <CommunicationPolicy />
      <p>
        Use the message button on the project or auction page, so that the chat belongs to that project. Chats support text
        and voice messages of up to 60 seconds. Other files cannot be attached. Apart from the reported deals described above,
        only the members of a chat can read it in Foundry.
      </p>
    </>
  )],
  ['notifications', 'Notifications and deadlines', (
    <>
      <p>
        Foundry notifies you inside the platform about messages, reviews, bids, auctions, deals, reports and your account. You are
        responsible for checking them, above all before auction deadlines. Codes are the only thing sent by email.
      </p>
      <p>Auction and deal times are shown in Pakistan Standard Time (PKT). A missed notification does not extend a deadline.</p>
    </>
  )],
  ['reports', 'Reports, disputes and evidence', (
    <>
      <p>
        Members can report projects, challenges and comments. A seller can report the winner of their auction and attach up
        to {EVIDENCE_IMAGES} images, {EVIDENCE_BYTES / 1024 / 1024} MB in total. Only administrators and that seller can see the images. A buyer who
        has a problem with a seller can report the project while its page is open to them.
      </p>
      <p>
        A report is an allegation: nobody is penalised until an administrator has reviewed it. Decisions about auction
        winners are recorded with the administrator, the time and a reason. Reports must be honest. Foundry decides about the use of its
        platform. It does not settle legal claims or recover money.
      </p>
      <p>
        The evidence field accepts any picture, so Foundry does not block external screenshots technically. Administrators
        do not accept them as communication evidence. Pictures of other facts, such as a payment receipt, may be attached.
      </p>
    </>
  )],
  ['privacy', 'Privacy and data retention', (
    <>
      <p>
        Foundry stores your account details, profile, projects and files, bids, messages, posts, reports, notifications and
        assistant chats to run the platform. Passwords are stored only as a hash. Private pages require a sign-in.
      </p>
      <p>
        Data is kept while it is needed for the platform and its records. You can delete your own assistant chats, and
        projects and posts as described in these terms. There is currently no button to delete an account or a private message. Bids,
        auction results, reports and decisions are kept as a record.
      </p>
      <p>
        Emails are delivered by an email provider, and AI features use an external provider as described above. No online
        service is perfectly secure, so do not share sensitive data that a deal does not need.
      </p>
    </>
  )],
  ['conduct', 'Prohibited content and conduct', (
    <>
      <p>You must not:</p>
      <ul>
        <li>publish illegal, hateful, sexual, violent or malicious content, or spam;</li>
        <li>copy the work of others or sell a project without the right to do so;</li>
        <li>mislead people about a project, its price, its condition or who you are;</li>
        <li>impersonate others, or harass, threaten or defraud them;</li>
        <li>place bids you do not intend to honour, manipulate prices or bid through other accounts;</li>
        <li>send false reports or altered evidence;</li>
        <li>attack, overload or bypass the protections of the platform, or collect the data of its members.</li>
      </ul>
    </>
  )],
  ['enforcement', 'Warnings, restrictions and suspension', (
    <>
      <p>
        After a review, administrators can reject projects, hide or remove posts and comments, record a warning or a strike, restrict
        bidding for a limited time and suspend an account.
      </p>
      <p>
        A suspended account is signed out and cannot sign in, and its projects are not public. An administrator can restore it.
        A suspension does not end what buyer and seller already owe each other. You can stop using Foundry at any time.
      </p>
    </>
  )],
  ['availability', 'Availability and limits of the service', (
    <>
      <p>
        Foundry is provided as it is. It can be interrupted, contain errors or change. Auctions close by the clock of the
        server, so do not wait for the last seconds to bid. Keep your own copies of files that matter to you.
      </p>
      <p>
        AI answers can be wrong or incomplete, and voice input can be misheard. Check important facts on the project page or
        with the seller. The assistant cannot bid, buy, send messages or change anything for you.
      </p>
    </>
  )],
  ['changes', 'Changes to these terms and your acceptance', (
    <>
      <p>
        By using Foundry you agree to follow these terms. In addition, you must tick &ldquo;I Understand &amp; I Accept&rdquo; before
        you start an auction and before every bid. Foundry then stores your account, the version of these terms and
        the time with that auction or bid. Creating an account does not record a separate acceptance.
      </p>
      <p>
        When the terms change, the version at the top of this page changes, and your next auction or bid needs the new
        version. Earlier auctions and bids keep the version that was accepted for them.
      </p>
      <p>
        This document is a platform policy draft. It has not been reviewed by a lawyer and needs appropriate legal review
        before any public commercial use.
      </p>
    </>
  )],
]

export default function TermsPage() {
  return (
    <main className="subpage">
      <div className="shell narrow-shell terms-page">
        <Link href="/" className="back-link">← Foundry home</Link>
        <span className="section-kicker">Version {TERMS_VERSION}</span>
        <h1>Terms &amp; <em>Conditions</em></h1>
        <p className="status-box" role="note">Draft platform policy. It needs review by a lawyer and is not legal advice.</p>
        <p className="section-intro">
          The rules for using Foundry: accounts, projects, normal sales, auctions, messages, reports and privacy.
        </p>
        <nav aria-label="Sections">
          <ol>
            {SECTIONS.map(([id, title]) => <li key={id}><a href={'#' + id}>{title}</a></li>)}
          </ol>
        </nav>
        {SECTIONS.map(([id, title, body], index) => (
          <section id={id} key={id}>
            <h2>{index + 1}. {title}</h2>
            {body}
          </section>
        ))}
      </div>
    </main>
  )
}
