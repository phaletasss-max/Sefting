export const empresaFixture={
 legacy_id:"config-empresa",nombre:"Empresa ficticia",nombre_comercial:"Prueba",ruc:"20000000000",
 direccion:"Dirección ficticia",ciudad:"Ciudad",telefono:"900000000",whatsapp:"51900000000",
 email:"prueba@example.test",eslogan:"Prueba",rubro:"Taller"
};
export const productoFixture={
 legacy_id:"p",slug:"filtro",nombre:"Filtro",categoria:"Repuestos",marca:"Prueba",descripcion:"",
 unidad:"UND",tipo:"almacenable",activo:true,costo:12,precio_minorista:50,proveedor_legacy_id:null
};
export const stockFixture=[
 {legacy_id:"e1",producto_legacy_id:"p",almacen_legacy_id:"almacen1",fisico:2},
 {legacy_id:"e2",producto_legacy_id:"p",almacen_legacy_id:"almacen2",fisico:3}
];
export const importFixture={empresa:empresaFixture,productos:[productoFixture],existencias:stockFixture};
