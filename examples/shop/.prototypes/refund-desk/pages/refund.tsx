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
    <Shell title="申请退款" description={`${order.id}, ${order.customer}`}>
      <Card>
        <CardContent>
          <FieldGroup>
            <FieldSet>
              <FieldLegend>退哪些商品</FieldLegend>
              {order.lines.map((line) => (
                <FieldLabel key={line.sku} htmlFor={line.sku}>
                  <Field orientation="horizontal">
                    <Checkbox id={line.sku} checked={skus.includes(line.sku)} onCheckedChange={(on) => setSkus((all) => (on ? [...all, line.sku] : all.filter((sku) => sku !== line.sku)))} />
                    <FieldContent>
                      <span>{line.name}</span>
                      <FieldDescription>
                        {line.option}, 数量 {line.quantity}
                      </FieldDescription>
                    </FieldContent>
                    <span className="tabular-nums">{money(line.price * line.quantity)}</span>
                  </Field>
                </FieldLabel>
              ))}
              {tried && !chosen.length && <FieldError>请至少选择一件商品</FieldError>}
            </FieldSet>
            <FieldSet>
              <FieldLegend>退款原因</FieldLegend>
              <RadioGroup value={reason} onValueChange={(value) => setReason(String(value))} className="sm:grid-cols-2">
                {reasons.map((item) => (
                  <Field key={item} orientation="horizontal">
                    <RadioGroupItem id={item} value={item} />
                    <FieldLabel htmlFor={item}>{item}</FieldLabel>
                  </Field>
                ))}
              </RadioGroup>
              {tried && !reason && <FieldError>请选择退款原因</FieldError>}
            </FieldSet>
            <Field>
              <FieldLabel htmlFor="note">备注 (选填)</FieldLabel>
              <Textarea id="note" placeholder="例如: 杯口有裂纹, 客户已提供照片" />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-wrap justify-between gap-3">
          <span>
            退款金额 <strong className="tabular-nums">{money(total(chosen))}</strong>
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" onClick={back}>
              取消
            </Button>
            <Button size="lg" onClick={review}>
              下一步
            </Button>
          </div>
        </CardFooter>
      </Card>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认退款 {money(total(chosen))}?</AlertDialogTitle>
            <AlertDialogDescription>款项会原路退回给 {order.customer}, 提交后不能撤销.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>再检查一下</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>确认退款</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Shell>
  );
}
