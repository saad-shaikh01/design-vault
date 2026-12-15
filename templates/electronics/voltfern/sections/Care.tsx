import s from "../site.module.css";
export default function Care() {
  return (
    <section data-section="help" id="section-help" className={s.split}>
      <div>
        <small>OWNERSHIP GUIDE</small>
        <h1>
          Gear <em>care.</em>
        </h1>
        <p>
          Sample policies for the US demo store. No orders or claims are
          processed here.
        </p>
      </div>
      <div>
        {[
          [
            "One-year warranty",
            "Manufacturing faults are covered for 12 months from delivery. Keep your receipt and the serial number. Accidental damage and normal battery wear are excluded.",
          ],
          [
            "30-day returns",
            "Return gear with all cables, tips and packaging within 30 days of delivery. Remove paired accounts and reset watches first. Allow five business days after inspection for a refund.",
          ],
          [
            "US ground shipping",
            "Contiguous US delivery takes 3–5 business days. Ground shipping costs $5 or is free on orders over $50 before tax.",
          ],
          [
            "First pairing",
            "Charge your audio device, then hold the pairing button until the light pulses. For Dew, leave both buds inside the open case. Select the model name under Bluetooth on your phone.",
          ],
          [
            "Slow charging",
            "Check the wattage supported by the device and cable. Use a USB-C PD cable rated for at least 60 W with Sprig. Charging slows near full capacity or when a device is warm.",
          ],
          [
            "Watch GPS",
            "Start an outdoor workout in an open area. Wait for a steady satellite icon before running. Sync the watch with your phone before long outings to refresh satellite data.",
          ],
        ].map(([q, a], i) => (
          <details key={q} id={"policy" + i} open={i < 4}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
