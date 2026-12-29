import { useState } from "react";
import { useNav } from "@prototype/runtime";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { money, reasons, total, useOrder } from "../data";
import { Shell } from "../parts";

export function Refund() {
  const { go, back, params } = useNav();
  const [order, update] = useOrder();
  const [skus, setSkus] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(params.state === "invalid");
  const [confirming, setConfirming] = useState(false);
  const chosen = order.lines.filter((line) => skus.includes(line.sku));

  const review = () => {
    setTried(true);
    if (chosen.length && reason) setConfirming(true);
  };
  const confirm = () => {
    update({ status: "refunded", refund: { skus, reason } });
    go("done", { id: order.id });
  };

  return (
    <Shell title="Start refund" description={`${order.id}, ${order.customer}`}>
      <Card>
        <CardContent>
          <FieldGroup>
            <FieldSet>
              <FieldLegend>Items to refund</FieldLegend>
              {order.lines.map((line) => (
                <FieldLabel key={line.sku} htmlFor={line.sku}>
                  <Field orientation="horizontal">
                    <Checkbox id={line.sku} checked={skus.includes(line.sku)} onCheckedChange={(on) => setSkus((all) => (on ? [...all, line.sku] : all.filter((sku) => sku !== line.sku)))} />
                    <FieldContent>
                      <span>{line.name}</span>
                      <FieldDescription>
                        {line.option}, qty {line.quantity}
                      </FieldDescription>
                    </FieldContent>
                    <span className="tabular-nums">{money(line.price * line.quantity)}</span>
                  </Field>
                </FieldLabel>
              ))}
              {tried && !chosen.length && <FieldError>Choose at least one item</FieldError>}
            </FieldSet>
            <FieldSet>
              <FieldLegend>Reason</FieldLegend>
              <RadioGroup value={reason} onValueChange={(value) => setReason(String(value))} className="sm:grid-cols-2">
                {reasons.map((item, index) => (
                  <Field key={item} orientation="horizontal">
                    <RadioGroupItem id={`reason-${index}`} value={item} />
                    <FieldLabel htmlFor={`reason-${index}`}>{item}</FieldLabel>
                  </Field>
                ))}
              </RadioGroup>
              {tried && !reason && <FieldError>Choose a reason</FieldError>}
            </FieldSet>
            <Field>
              <FieldLabel htmlFor="note">Note (optional)</FieldLabel>
              <Textarea id="note" placeholder="For example: the rim is cracked, customer sent a photo" />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-wrap justify-between gap-3">
          <span>
            Refund total <strong className="tabular-nums">{money(total(chosen))}</strong>
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" onClick={back}>
              Cancel
            </Button>
            <Button size="lg" onClick={review}>
              Next
            </Button>
          </div>
        </CardFooter>
      </Card>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refund {money(total(chosen))}?</AlertDialogTitle>
            <AlertDialogDescription>The money goes back to {order.customer} the way they paid. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Check again</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>Refund now</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Shell>
  );
}
