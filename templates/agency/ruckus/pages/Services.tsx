import Offers from "../sections/Offers";
import Questions from "../sections/Questions";
import Invite from "../sections/Invite";
import s from "../site.module.css";
export default function Services() {
  return (
    <>
      <div className={s.top}>
        <h1>Services</h1>
        <p>
          Book a single discipline or bring us in from the first customer
          interview. Open each service for scope and starting fees.
        </p>
      </div>
      <Offers />
      <div className={s.hot}>
        <small>Sample engagement / UK</small>
        <h2>Launch sprint</h2>
        <p>
          Ten weeks from discovery to first media review. £29,000 covers the
          three studio fees. Reserve another £10,000 for media. Talent, travel,
          usage and VAT are quoted separately.
        </p>
      </div>
      <Questions />
      <Invite />
    </>
  );
}
