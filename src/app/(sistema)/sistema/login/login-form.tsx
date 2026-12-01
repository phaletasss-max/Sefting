"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTransition } from "react";
import { loginSchema } from "@/lib/sistema/schema";
import { login } from "../actions";

export function LoginForm({ disabled }: { disabled: boolean }) {
  const [pending, start] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(loginSchema) });
  return (
    <form
      className="erp-form"
      onSubmit={handleSubmit((values) =>
        start(async () => {
          const form = new FormData();
          form.set("email", values.email);
          form.set("password", values.password);
          await login(form);
        }),
      )}
    >
      <label>
        Correo electrónico
        <input
          type="email"
          autoComplete="username"
          required
          {...register("email")}
        />
      </label>
      {errors.email && <p role="alert">Ingresa un correo válido.</p>}
      <label>
        Contraseña
        <input
          type="password"
          autoComplete="current-password"
          required
          {...register("password")}
        />
      </label>
      <button className="btn" type="submit" disabled={disabled || pending}>
        {pending ? "Ingresando…" : "Ingresar"}
      </button>
    </form>
  );
}
