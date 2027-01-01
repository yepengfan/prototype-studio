import { Sample } from "@prototype/runtime";
import { useState } from "react";
import { QuantityStepper } from "./QuantityStepper";

export default function Samples() {
  const [value, setValue] = useState(2);
  return (
    <>
      <Sample title="Usual, try it">
        <QuantityStepper label="Mountain tea" value={value} max={5} onChange={setValue} />
      </Sample>
      <Sample title="Nothing yet: less is off">
        <QuantityStepper label="Mountain tea" value={0} onChange={() => {}} />
      </Sample>
      <Sample title="At its limit, with the reason">
        <QuantityStepper label="Beeswax candle" value={3} max={3} note="Only 3 left" onChange={() => {}} />
      </Sample>
      <Sample title="Large amount and a long reason">
        <QuantityStepper label="Olive wood spoon" value={1250} max={1250} note="Only 1250 left, the next delivery comes in two weeks" onChange={() => {}} />
      </Sample>
    </>
  );
}
