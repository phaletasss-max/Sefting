"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { carStops } from "@/content/site";
import { WhatsApp } from "./whatsapp";
import styles from "./car-showcase.module.css";
import { ServiceIcon } from "./service-icon";

const segments = carStops.length + 2;

export function CarShowcase({
  image,
  numero,
  ciudad,
}: {
  image: string;
  numero: string;
  ciudad: string;
}) {
  const section = useRef<HTMLElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const target = useRef<{
    step: number;
    position: number;
    expires: number;
  } | null>(null);
  const [motion, setMotion] = useState<boolean | null>(null);
  const [step, setStep] = useState(0);
  const stop = motion ? carStops[step - 1] : undefined;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    function update() {
      frame = 0;
      const reduced = preference.matches;
      setMotion(!reduced);
      if (reduced || !section.current || !scene.current) return;
      const bounds = section.current.getBoundingClientRect();
      const travel = bounds.height - scene.current.offsetHeight;
      if (travel <= 0) return;
      const top = Number.parseFloat(getComputedStyle(scene.current).top) || 0;
      const progress = (top - bounds.top) / travel;
      const natural = Math.max(
        0,
        Math.min(segments - 1, Math.floor(progress * segments)),
      );
      if (target.current) {
        if (
          Math.abs(window.scrollY - target.current.position) < 3 ||
          performance.now() >= target.current.expires
        )
          target.current = null;
        else {
          setStep(target.current.step);
          return;
        }
      }
      setStep(natural);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    function cancelJump() {
      target.current = null;
      schedule();
    }
    function returnToOverview(event: globalThis.KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        preference.matches ||
        !section.current ||
        !scene.current
      )
        return;
      const bounds = section.current.getBoundingClientRect();
      const top = Number.parseFloat(getComputedStyle(scene.current).top) || 0;
      const current = Number(scene.current.dataset.step);
      if (
        current === 0 ||
        bounds.bottom <= top + scene.current.offsetHeight ||
        bounds.top >= top
      )
        return;
      event.preventDefault();
      const position = Math.max(0, window.scrollY + bounds.top - top);
      target.current = { step: 0, position, expires: performance.now() + 1500 };
      setStep(0);
      window.scrollTo({ top: position, behavior: "smooth" });
    }
    preference.addEventListener("change", cancelJump);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", cancelJump, { passive: true });
    window.addEventListener("wheel", cancelJump, { passive: true });
    window.addEventListener("touchstart", cancelJump, { passive: true });
    window.addEventListener("scrollend", cancelJump, { passive: true });
    window.addEventListener("keydown", returnToOverview);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      preference.removeEventListener("change", cancelJump);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", cancelJump);
      window.removeEventListener("wheel", cancelJump);
      window.removeEventListener("touchstart", cancelJump);
      window.removeEventListener("scrollend", cancelJump);
      window.removeEventListener("keydown", returnToOverview);
    };
  }, []);

  // A second measurement after enabling sticky positioning also covers scroll restoration.
  useEffect(() => {
    if (!motion) return;
    const frame = requestAnimationFrame(() =>
      window.dispatchEvent(new Event("scroll")),
    );
    return () => cancelAnimationFrame(frame);
  }, [motion]);

  function jump(next: number) {
    if (!section.current || !scene.current) return;
    if (!motion) {
      const card = document.getElementById(
        `servicio-${carStops[next - 1]?.slug}`,
      );
      card?.focus();
      return;
    }
    const bounds = section.current.getBoundingClientRect();
    const top = Number.parseFloat(getComputedStyle(scene.current).top) || 0;
    const distance = bounds.height - scene.current.offsetHeight;
    const position = Math.max(
      0,
      window.scrollY +
        bounds.top -
        top +
        (next ? ((next + 0.5) / segments) * distance : 0),
    );
    target.current = {
      step: next,
      position,
      expires: performance.now() + 1500,
    };
    setStep(next);
    window.scrollTo({ top: position, behavior: "smooth" });
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape" && motion && step !== 0) {
      event.preventDefault();
      jump(0);
      buttons.current[stop ? step - 1 : 0]?.focus({ preventScroll: true });
      return;
    }
    const current = buttons.current.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    const delta =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (current + delta + carStops.length) % carStops.length;
    buttons.current[next]?.focus({ preventScroll: true });
    jump(next + 1);
  }

  const shiftX = stop ? stop.camara.x - stop.hotspot[0] : 0;
  const shiftY = stop ? stop.camara.y - stop.hotspot[1] : 0;
  return (
    <section
      ref={section}
      className={styles.showcase}
      data-motion={motion ?? "pending"}
      aria-label="Explora los servicios de Sefting"
      onKeyDown={onKey}
    >
      <div ref={scene} className={styles.scene} data-step={step}>
        <div className={styles.heading}>
          <div className={styles.kicker}>{ciudad}, Perú</div>
          <h1>Taller automotriz</h1>
          <div className={styles.actions}>
            <Link href="/cita" className="btn">
              Agendar cita
            </Link>
            <WhatsApp
              numero={numero}
              message="Hola, quiero consultar por los servicios de Sefting."
              outline
            >
              WhatsApp
            </WhatsApp>
          </div>
        </div>
        <div className={styles.frame}>
          <div className={styles.grid} aria-hidden="true" />
          <div
            className={styles.camera}
            style={{
              transformOrigin: stop
                ? `${stop.hotspot[0]}% ${stop.hotspot[1]}%`
                : "50% 50%",
              transform: `translate(${shiftX}%, ${shiftY}%) scale(${stop?.camara.zoom ?? 1})`,
            }}
          >
            <Image
              src={image}
              alt="Auto con puntos de servicio"
              fill
              priority
              sizes="(max-width: 767px) 100vw, 900px"
            />
          </div>
          {carStops.map((item, index) => {
            const zoom = stop?.camara.zoom ?? 1;
            const x = stop
              ? (item.hotspot[0] - stop.hotspot[0]) * zoom + stop.camara.x
              : item.hotspot[0];
            const y = stop
              ? (item.hotspot[1] - stop.hotspot[1]) * zoom + stop.camara.y
              : item.hotspot[1];
            return (
              <button
                key={item.slug}
                ref={(button) => {
                  buttons.current[index] = button;
                }}
                type="button"
                className={styles.point}
                data-active={stop === item}
                data-muted={Boolean(stop && stop !== item)}
                data-side={item.hotspot[0] > 72 ? "left" : "right"}
                style={{
                  left: `${Math.max(8, Math.min(92, x))}%`,
                  top: `${Math.max(15, Math.min(85, y))}%`,
                }}
                onClick={() => jump(index + 1)}
                aria-label={item.name}
                aria-pressed={motion ? stop === item : undefined}
                disabled={motion === null}
              >
                <span className={styles.icon} aria-hidden="true">
                  <span />
                </span>
                <span className={styles.label} aria-hidden="true">
                  {item.short}
                </span>
              </button>
            );
          })}
        </div>
        <div className={styles.detail}>
          <span className="sr-only" aria-live="polite" aria-atomic="true">
            {stop ? stop.name : ""}
          </span>
          {stop ? (
            <article className={styles.card} aria-labelledby="servicio-activo">
              <div className={styles.summary}>
                <h2 id="servicio-activo">{stop.name}</h2>
                <p>{stop.description}</p>
              </div>
              <ul>
                {stop.includes.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <div className={styles.actions}>
                <Link className="btn" href={`/servicios/${stop.slug}`}>
                  Ver servicio
                </Link>
                <WhatsApp
                  numero={numero}
                  message={`Hola, quiero cotizar el servicio de ${stop.name.toLowerCase()}.`}
                  outline
                >
                  Cotizar por WhatsApp
                </WhatsApp>
              </div>
            </article>
          ) : (
            <p className={styles.guide}>
              {motion && step === segments - 1
                ? "Sigue bajando para ver todos los servicios."
                : "Explora los servicios en el auto."}
            </p>
          )}
        </div>
        <a
          className={styles.skip}
          href="#servicios"
          onClick={() => {
            target.current = null;
          }}
        >
          Saltar animación <ServiceIcon name="down" className="size-4" />
        </a>
      </div>
    </section>
  );
}
