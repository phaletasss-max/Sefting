"use client";

import { useId, useState } from "react";
import data from "@/data/vehiculos-vpic.json";

const catalog: Record<string, string[]> = data;
const brands = Object.keys(catalog);
const normalize = (value: string) => value.trim().toLocaleLowerCase("es");

export function VehiculoMarcaModelo() {
  const id = useId();
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const brandQuery = normalize(brand);
  const matchedBrand = brands.find(
    (option) => normalize(option) === brandQuery,
  );
  const suggestedBrands = brands.filter((option) =>
    normalize(option).startsWith(brandQuery),
  );
  const models = matchedBrand ? catalog[matchedBrand] : [];

  return (
    <>
      <label>
        Marca
        <input
          name="marca"
          list={`${id}-marcas`}
          value={brand}
          onChange={(event) => {
            const nextBrand = event.target.value;
            if (normalize(nextBrand) !== brandQuery) setModel("");
            setBrand(nextBrand);
          }}
          required
          maxLength={80}
          autoComplete="off"
        />
        <datalist id={`${id}-marcas`}>
          {suggestedBrands.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      </label>
      <label>
        Modelo
        <input
          name="modelo"
          list={`${id}-modelos`}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          required
          maxLength={80}
          autoComplete="off"
        />
        <datalist id={`${id}-modelos`}>
          {models.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      </label>
    </>
  );
}
