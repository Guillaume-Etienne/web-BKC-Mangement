import type { Tr } from './types'

// Accounting → « To check » (2026-12-15). {n}, {date}, {name}, {days} are
// replaced by the screen.
export const toCheckI18n = {
  // The lists (checkbox label + tooltip)
  k_unverified:             { fr: 'Paiements à vérifier', en: 'Payments to verify', es: 'Pagos por verificar' },
  k_unverified_hint:        { fr: 'Saisis, mais pas encore comparés à la caisse ou au compte en banque', en: 'Recorded but not yet checked against the cash or the bank account', es: 'Registrados, pero aún no comprobados con la caja o la cuenta bancaria' },
  k_review:                 { fr: 'Anciens paiements à revoir une fois', en: 'Old payments to look at once', es: 'Pagos antiguos a revisar una vez' },
  k_review_hint:            { fr: 'Saisis avant le 15/12/2026, quand les walk-ins, les onglets et le formulaire de paiement marquaient un paiement vérifié tout seuls. À revoir une fois chacun : OK si l\'argent est bien arrivé ; sinon, ouvrir la résa et corriger.', en: 'Recorded before 15/12/2026, when walk-ins, tab payments and the payment form marked a payment verified on their own. Check each one once: OK if the money really came in; otherwise open the booking and fix it.', es: 'Registrados antes del 15/12/2026, cuando los walk-ins, las cuentas y el formulario de pago marcaban un pago como verificado solos. Revisar cada uno una vez: OK si el dinero llegó; si no, abrir la reserva y corregirla.' },
  k_left_owing:             { fr: 'Partis sans tout payer', en: 'Left without paying everything', es: 'Se fueron sin pagarlo todo' },
  k_left_owing_hint:        { fr: 'Le séjour ou le walk-in est terminé (ou finit aujourd\'hui) et il reste un solde dû. Compte les paiements encore à vérifier.', en: 'The stay or the walk-in is over (or ends today) and a balance is still due. Includes the payments still to verify.', es: 'La estancia o el walk-in ha terminado (o termina hoy) y queda un saldo pendiente. Incluye los pagos aún por verificar.' },
  k_soon_no_payment:        { fr: 'Ici bientôt, rien payé', en: 'Here soon, nothing paid', es: 'Llegan pronto, nada pagado' },
  k_soon_no_payment_hint:   { fr: 'Un séjour en cours ou qui commence dans les {days} jours, avec un solde et aucun paiement', en: 'A stay under way or starting within {days} days, with a balance and no payment at all', es: 'Una estancia en curso o que empieza en {days} días, con saldo y sin ningún pago' },
  k_agency_uninvoiced:      { fr: 'Pas encore facturé à l\'agence', en: 'Not invoiced to the agency yet', es: 'Aún no facturado a la agencia' },
  k_agency_uninvoiced_hint: { fr: 'Des prestations dues par l\'agence, sur aucune facture. Net de la commission de l\'agence.', en: 'Services the agency owes us that are on no invoice. Net of the agency\'s commission.', es: 'Servicios que nos debe la agencia y que no están en ninguna factura. Neto de la comisión de la agencia.' },
  k_agency_unpaid:          { fr: 'Factures agence non payées', en: 'Agency invoices not paid', es: 'Facturas de agencia no pagadas' },
  k_agency_unpaid_hint:     { fr: 'Factures faites pour une agence et pas marquées payées. Net de la commission de l\'agence.', en: 'Invoices drawn up for an agency and not marked paid. Net of the agency\'s commission.', es: 'Facturas hechas a una agencia y no marcadas como pagadas. Neto de la comisión de la agencia.' },
  k_no_price:               { fr: 'Prestations sans prix', en: 'Services without a price', es: 'Servicios sin precio' },
  k_no_price_hint:          { fr: 'Une chambre, un cours ou une location sans prix : le client ne paie rien pour ça. Un prix tapé à 0 exprès n\'est pas signalé.', en: 'A room, lesson or rental with no price: the guest is billed nothing for it. A price typed as 0 on purpose is left out.', es: 'Una habitación, clase o alquiler sin precio: no se le cobra nada al cliente. Un precio puesto a 0 a propósito no se señala.' },

  // One-click selections
  p_daily:          { fr: '📅 Tous les jours', en: '📅 Every day', es: '📅 Cada día' },
  p_daily_hint:     { fr: 'Paiements à vérifier, partis avec un solde, arrivées proches sans rien payé', en: 'Payments to verify, guests gone with a balance, stays soon with nothing paid', es: 'Pagos por verificar, clientes que se fueron con saldo, llegadas próximas sin pagar' },
  p_owed:           { fr: '💶 On nous doit', en: '💶 Owed to us', es: '💶 Nos deben' },
  p_owed_hint:      { fr: 'Tout ce que les clients et les agences nous doivent encore', en: 'Everything guests and agencies still owe us', es: 'Todo lo que clientes y agencias aún nos deben' },
  p_payments:       { fr: '✓ Paiements', en: '✓ Payments', es: '✓ Pagos' },
  p_payments_hint:  { fr: 'Paiements à vérifier, et les anciens à revoir une fois', en: 'Payments to verify, and the old ones to look at once', es: 'Pagos por verificar, y los antiguos a revisar una vez' },
  p_agencies:       { fr: '🤝 Agences', en: '🤝 Agencies', es: '🤝 Agencias' },
  p_agencies_hint:  { fr: 'Pas encore facturé, et factures non payées', en: 'Not invoiced yet, and invoices not paid', es: 'Aún no facturado, y facturas no pagadas' },
  p_all:            { fr: 'Tout', en: 'Everything', es: 'Todo' },
  p_all_hint:       { fr: 'Toutes les listes', en: 'All the lists', es: 'Todas las listas' },
  choose:           { fr: 'Choisir…', en: 'Choose…', es: 'Elegir…' },
  custom:           { fr: 'Perso', en: 'Custom', es: 'Personalizado' },
  pick_hint:        { fr: 'Choisis un bouton ci-dessus, ou coche une liste dans « Choisir… ».', en: 'Pick a button above, or tick a list under « Choose… ».', es: 'Elige un botón arriba, o marca una lista en « Elegir… ».' },

  // Blocks
  nothing_here:     { fr: '✓ Rien ici', en: '✓ Nothing here', es: '✓ Nada aquí' },
  confirmed_n:      { fr: '✓ Confirmé ({n})', en: '✓ Confirmed ({n})', es: '✓ Confirmado ({n})' },
  confirmed_on:     { fr: 'Confirmé le {date}', en: 'Confirmed on {date}', es: 'Confirmado el {date}' },
  changed_since:    { fr: '⚠ Confirmé le {date}, mais ça a changé depuis', en: '⚠ Confirmed on {date}, but it has changed since', es: '⚠ Confirmado el {date}, pero ha cambiado desde entonces' },
  open_booking:     { fr: 'Ouvrir la résa', en: 'Open the booking', es: 'Abrir la reserva' },
  walk_in:          { fr: 'walk-in', en: 'walk-in', es: 'walk-in' },
  provisional:      { fr: 'provisoire', en: 'provisional', es: 'provisional' },

  // Columns
  col_date:         { fr: 'Date', en: 'Date', es: 'Fecha' },
  col_booking:      { fr: 'Résa', en: 'Booking', es: 'Reserva' },
  col_client:       { fr: 'Client', en: 'Client', es: 'Cliente' },
  col_method:       { fr: 'Moyen', en: 'Method', es: 'Método' },
  col_amount:       { fr: 'Montant', en: 'Amount', es: 'Importe' },
  col_notes:        { fr: 'Notes', en: 'Notes', es: 'Notas' },
  col_dates:        { fr: 'Dates', en: 'Dates', es: 'Fechas' },
  col_total:        { fr: 'Total', en: 'Total', es: 'Total' },
  col_paid:         { fr: 'Payé', en: 'Paid', es: 'Pagado' },
  col_due:          { fr: 'Dû', en: 'Due', es: 'Pendiente' },
  col_agency:       { fr: 'Agence', en: 'Agency', es: 'Agencia' },
  col_guests:       { fr: 'Clients', en: 'Guests', es: 'Clientes' },
  col_lines:        { fr: 'Lignes', en: 'Lines', es: 'Líneas' },
  col_net:          { fr: 'Net', en: 'Net', es: 'Neto' },
  col_invoice:      { fr: 'Facture', en: 'Invoice', es: 'Factura' },
  col_status:       { fr: 'Statut', en: 'Status', es: 'Estado' },
  col_no_price:     { fr: 'Sans prix', en: 'Without a price', es: 'Sin precio' },
  sent_on:          { fr: 'envoyée le {date}', en: 'sent {date}', es: 'enviada el {date}' },
  drawn_not_sent:   { fr: 'faite le {date}, pas envoyée', en: 'drawn up {date}, not sent', es: 'hecha el {date}, no enviada' },

  // What has no price
  np_room:          { fr: 'Chambre {name}', en: 'Room {name}', es: 'Habitación {name}' },
  np_lesson:        { fr: 'Cours {name}', en: 'Lesson {name}', es: 'Clase {name}' },
  np_rental:        { fr: 'Location {name}', en: 'Rental {name}', es: 'Alquiler {name}' },
  np_stay:          { fr: 'Séjour {name} (aucun séjour saisi)', en: 'Stay {name} (no stay entered)', es: 'Estancia {name} (ninguna estancia registrada)' },

  // Actions
  verify:           { fr: '✓ Vérifier', en: '✓ Verify', es: '✓ Verificar' },
  ok:               { fr: '✓ OK', en: '✓ OK', es: '✓ OK' },
  confirm:          { fr: '✓ Confirmer', en: '✓ Confirm', es: '✓ Confirmar' },
  undo:             { fr: '↺ Annuler', en: '↺ Undo', es: '↺ Deshacer' },
  undo_verify:      { fr: '↺ Dé-vérifier', en: '↺ Unverify', es: '↺ Desverificar' },
  cancel:           { fr: 'Annuler', en: 'Cancel', es: 'Cancelar' },
  note_placeholder: { fr: 'Note (facultative) — ex. « paiera demain en cash »', en: 'Note (optional) — e.g. « will pay cash tomorrow »', es: 'Nota (opcional) — p. ej. « pagará mañana en efectivo »' },
} satisfies Record<string, Tr>
