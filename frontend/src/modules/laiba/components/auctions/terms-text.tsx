import Link from 'next/link'

// The wording people accept. When it changes, change TERMS_VERSION in utils/auctions.ts and in the API's auction-policy.ts.

export function CommunicationPolicy() {
  return (
    <>
      <p>
        Buyer and seller must hold all deal-related communication in Foundry&apos;s internal messages.
      </p>
      <p>
        In a dispute or a seller or buyer report, only communication recorded in Foundry&apos;s internal chat is accepted
        as communication evidence. WhatsApp messages, screenshots of external chats and conversations on other platforms
        are not accepted as a substitute.
      </p>
      <p>
        When a seller reports an auction winner, Foundry administrators can read the internal chat between those two about
        that project. They cannot write in it, every access is recorded, and other private chats stay closed to them.
      </p>
    </>
  )
}

export function SellerTerms() {
  return (
    <>
      <p>
        By starting this auction, you offer the project for sale to the highest eligible bidder. While buyers have bids on
        it or a deal is open, you cannot edit, delete or sell it elsewhere. Once the winner confirms, the Deal Lock closes
        the project to everyone but you, the winner and administrators.
      </p>
      <p>
        You can cancel an auction without bids yourself. Once a bid is placed, cancelling needs a reason and an
        administrator&apos;s approval.
      </p>
      <p>
        Mark the deal as completed only after payment and handover are finished. The project then becomes Sold Out
        permanently and is removed from public view.
      </p>
      <p>
        If the buyer declines or does not respond in time, there is no Deal Lock and the project is yours again at once. If
        the buyer confirms and does not complete the deal, you can report them with evidence, and an administrator decides
        whether to release the project. You can then offer it for normal sale or in a new auction. It never passes to the
        second-highest bidder.
      </p>
    </>
  )
}

export function CommitmentText() {
  return (
    <>
      <p>
        By placing this bid, you are making a serious commitment to purchase this project if you win the auction.
      </p>
      <p>
        If you become the highest bidder and win, you are expected to respond to the seller and proceed with the deal
        within the specified deadlines.
      </p>
      <p>
        If you win but fail to respond, ignore the seller, or refuse to proceed without a valid reason, the seller has
        the right to report you to Foundry administration.
      </p>
      <p>
        Verified reports may result in warnings, bidding restrictions, or account suspension after admin review.
      </p>
      <p>
        <strong>Only place a bid if you genuinely intend to purchase this project.</strong>
      </p>
    </>
  )
}

/** The button beside it stays disabled until this is ticked. The API checks the acceptance again. */
export function AcceptTerms({ accepted, onChange }: { accepted: boolean; onChange: (accepted: boolean) => void }) {
  return (
    <>
      <p className="muted-copy">
        Read the full <Link className="link-arrow" href="/terms" target="_blank">Terms &amp; Conditions</Link>.
      </p>
      <label className="commitment-check">
        <input type="checkbox" required checked={accepted} onChange={(event) => onChange(event.target.checked)} />
        <span>I Understand &amp; I Accept</span>
      </label>
    </>
  )
}
