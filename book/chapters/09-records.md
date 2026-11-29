# Records

The tuple `("Mira", 3)` is convenient while both positions are obvious. As the data
grows, names become more valuable than brevity:

```hexagon
let reservation = { guest = "Mira", seats = 3, confirmed = False }
```

This is a **record**: one value whose components are identified by field names. More
specifically, it is a **structural record**: its type comes from its fields rather than
from a declaration. Hexagon infers that type directly:

```text
{guest: String, seats: Int, confirmed: Bool}
```

Use a tuple when positions tell the story. Use a record when names do.

## Fields define the structure

A record type gives each field a type with `:`; a record literal binds each field with
`=`:

```hexagon
let origin: { x: Float, y: Float } = { x = 0.0, y = 0.0 }
```

One line, both tokens: `:` on the left says "is of type", `=` on the right says "binds".
That split runs through the whole language — `:` classifies, `=` binds, `:=` assigns,
`=>` maps — so the token alone tells you which kind of braces you are reading, without
checking where you are.

JavaScript spells its object literals the other way, and the habit is worth naming
early. `{x: 1}` is a parse error in Hexagon, with a fixit pointing at `=`. In the other
direction, `{x = 1}` is a JavaScript *destructuring default*, so a reader arriving from
JavaScript should read Hexagon's `=` as a binding, not a fallback. The emitted
JavaScript is unaffected: it is still `{x: 1}`, because that is JavaScript's separator.

Field order does not change the type. `{ x: Float, y: Float }` and
`{ y: Float, x: Float }` describe the same structure, although emitted JavaScript keeps
the literal's written order. A field name may appear only once in a literal or type.

The empty record is `{}` in both value and type position. This pays off the rule from
the Layout chapter: braces always mean records, never blocks.

Read a field with dot access:

```hexagon
let guest = reservation.guest
let seatCount = reservation.seats
```

The record type tells Hexagon that `guest` is `String` and `seatCount` is `Int`. Asking
for an absent field is a compile error that names the fields the record actually has.

## A function can require only the fields it uses

An unannotated function may infer a flexible record requirement:

```hexagon
let guestName(reservation) = reservation.guest

let first = guestName({ guest = "Mira", seats = 3 })
let second = guestName({ guest = "Noah", confirmed = True })
```

Both calls work. `guestName` requires a record containing a `guest` field of one
consistent type; it does not care which additional fields travel beside it.

This is **row polymorphism**: the function is polymorphic over the record fields it
does not mention. In ordinary inferred code, the machinery stays invisible. The useful
reader-facing rule is simply:

> A function that only reads particular fields can accept records containing at least
> those fields.

This flexibility is specific to records. It is not a general subtyping relationship,
and it does not turn nominal types into structural ones.

## An annotation is closed unless it says otherwise

Write `...` when an annotation should permit additional fields:

```hexagon
let guestName(reservation: { guest: String, ... }): String = reservation.guest
```

Without `...`, the annotation is exact:

```hexagon
let exactGuest(reservation: { guest: String }): String = reservation.guest

exactGuest({ guest = "Mira", seats = 3 }) -- error: extra field seats
```

The compiler can suggest `...` when the extra fields were probably intentional.

`...` belongs to the annotations of functions and values, where the compiler works out
from the body which fields are really used, and to `type` aliases, which are read
wherever they are used. It is refused in three kinds of place. Inside a `record` declaration's
field types and a union constructor's payload, a row is written once for every value
of the type, so a field that one construction added would silently belong to every
value. Anywhere in an `extern` declaration, there is no body to learn from, so a
field the declaration did not name could arrive from JavaScript unseen. Name the
fields, or give the field the type `JsValue` when it genuinely may hold anything.
The third place is a constraint's member header, which the Constraints chapter
introduces. It has no body either, so each instance would decide for itself which
extra fields a bare `...` stands for, and no caller would know to pass them. There,
name the fields, or give the tail a name, as the next example does.

Very occasionally, two annotations must preserve the same unknown remainder. A named
tail expresses that relationship:

```hexagon
let renameGuest(reservation: { guest: String, ...r }, guest: String): { guest: String, ...r } =
    { reservation with guest = guest }
```

The `r` means that every additional input field is also present in the result. Most
code lets inference discover this relationship and never writes a named tail.

## Updates create a new record

Records are immutable. An update makes a shallow copy and replaces selected fields,
naming the record it starts from and then the overrides:

```hexagon
let confirmedReservation = { reservation with confirmed = True }
```

Every overridden field must already exist and keep its field type:

```hexagon
{ reservation with seats = 4 } -- same record type
{ reservation with table = "window" } -- error: update cannot add a field
```

That last error is the point of the spelling. This is deliberately an update
operation, not unrestricted object merging: the result has the same type as the
input, and no override can introduce a field the input did not have. The word `with`
promises exactly that, so the rule reads as a confirmation rather than a surprise.

At least one override is required, and the record being updated must be named — a
plain name, or a dotted path like `p.position` or `Config.default`. If the record you
want comes out of a call, bind it first:

```hexagon
let base = defaultReservation(party)
let booked = { base with seats = 4 }
```

A dotted head updates the record it names, and nothing else. `{ p.position with x = 3.0 }`
builds a new *position*; there is no form that reaches into a nested field and hands
back a new `p`.

`with` is a contextual word rather than a reserved one, so nothing becomes
unspellable: a field may be called `with`, and so may a binding. `{ with = 3 }` is a
field, `{ with }` is a pun, and `{ with with x = 3 }` is an update whose record happens to
be named `with`.

## Copying without changing anything

`{ ...reservation }` — spread, no overrides — is the shallow copy. For a structural
record it is exactly that and nothing more; later in this chapter, the same spelling
gains an additional role for nominal records.

The copy keeps JavaScript's spelling on purpose, and the update does not, and the same
rule decides both: **borrow JavaScript's spelling only where JavaScript's meaning holds
exactly.** In JavaScript, `{...p}` *is* a shallow copy, so that borrow tells the truth.
But `{...p, x: 3.0}` in JavaScript means merge — later wins, new fields welcome — which
is precisely what a Hexagon update refuses to do. A spelling that promised merge would
have to be walked back by the rules around it, so update took a spelling that promises
update instead. Writing the JavaScript shape gets you a compile error pointing at
`with`:

```hexagon
{ ...reservation, seats = 4 } -- error: records update with `with`
{ ...a, ...b } -- error: Hexagon has no record merge
```

The emitted JavaScript is unaffected either way. An update compiles to the same spread
you would have written by hand — `{...reservation, seats: 4}` — because that is the
JavaScript idiom for this operation. The emitter translates idioms; it never changes
the shape of the work.

## Punning removes repeated names

When a field and its source binding share a name, the shorter form is available:

```hexagon
let guest = "Ari"
let seats = 2
let reservation = { guest, seats, confirmed = False }
```

Here `{ guest, seats }` means `{ guest = guest, seats = seats }`. The punned form is spelled
exactly like JavaScript's object shorthand; only the expansion differs. The explicit
form remains useful when the names differ.

Punning composes with update, where it is at its most useful — rebuilding a record
around a binding that already carries the field's name:

```hexagon
let reseat(reservation, seats) = { reservation with seats }
```

`{ reservation with seats }` means `{ reservation with seats = seats }`.

A simple record pattern uses the same visual idea to bind fields:

```hexagon
let { guest, seats } = reservation
```

This binds the `guest` and `seats` fields and ignores the unmentioned `confirmed`
field. The pattern-matching chapter will extend this syntax with renaming, nesting,
literals, and guards.

## The boundary is an ordinary object

Structural records require no wrapper:

```hexagon
export let origin: { x: Float, y: Float } = { x = 0.0, y = 0.0 }
```

```js
export const origin = {x: 0.0, y: 0.0};
```

```ts
export declare const origin: {x: number; y: number};
```

Field access and spread updates retain their JavaScript spellings. Static immutability
and inferred field requirements add guarantees without changing the runtime shape.

## A field can be named with a keyword

JavaScript objects often use words Hexagon reserves as field names: an event's
`type`, a promise-like's `then`. A field name always sits inside a record's braces or
after a dot, where nothing else could stand, so a keyword is an ordinary name there:

```hexagon
let click = { type = "click", x = 10 }
let kind = click.type
```

Punning is the one exception. `{ type }` means `{ type = type }`, which needs a variable
written bare as `type`, and a bare `type` is always the keyword. Write the field out
instead:

```hexagon
let { type = kind } = click
```

## A declaration gives a record identity

A structural record is identified by its fields. Sometimes a program needs a stronger
promise: two values should remain different even when their underlying fields happen
to look alike.

```hexagon
record UserId = { value: Int }
record OrderId = { value: Int }
```

`UserId` and `OrderId` are **nominal records**. Their types come from their
declarations—their names—not merely from their fields. They are therefore **nominal
types**: a function expecting `UserId` will reject an `OrderId`.

This is the crucial contrast:

- a structural record is identified by the fields it contains;
- a nominal record is identified by its `record` declaration.

A `type` alias can give a structural record another name, but it remains structural.
Use `type` for a better name; use `record` when the program needs a distinct type.

## A nominal record has a constructor

Construct a nominal record by calling its uppercase constructor with the exact
structural record it declares:

```hexagon
let userId = UserId({ value = 42 })
```

The constructor is an ordinary one-argument function. All declared fields are
required, extra fields are rejected, and its result has type `UserId` rather than
`{ value: Int }`.

Once constructed, ordinary record operations remain available:

```hexagon
let rawValue = userId.value
let nextUserId = { userId with value = userId.value + 1 }
```

The update preserves nominal identity: `nextUserId` is still `UserId`. The compiler
checks `value` against the declaration, and the JavaScript remains a plain object
spread.

## Crossing back to structure is explicit

A nominal record does not silently become a structural record, even when it visibly
has the required fields:

```hexagon
record Point = { x: Float, y: Float }

let xCoordinate(point: { x: Float, ... }): Float = point.x
let point = Point({ x = 3.0, y = 4.0 })

xCoordinate(point) -- error: Point is nominal
xCoordinate({ ...point }) -- accepted
```

The copy `{ ...point }` deliberately crosses from `Point` to its structural definition,
`{ x: Float, y: Float }`. Nothing crosses implicitly, so inference never has to guess
whether a value should retain or discard its identity.

The direction into the nominal type is equally explicit: call `Point(...)`.

```text
structural record --Point(...)--> Point --{...point}--> structural record
```

## Nominal records can have type parameters

```hexagon
record Box(a) = { value: a }

let numberBox = Box({ value = 42 })
let wordBox = Box({ value = "hello" })
```

The inferred types are `Box(Int)` and `Box(String)`. `Box(a)` remains nominal: it does
not unify with `{ value: a }` or with another record declaration that happens to contain
the same field.

## An exported nominal record stays an ordinary object

An exported record exposes its type and constructor. Its JavaScript value is still the
object itself:

```hexagon
export record Point = { x: Float, y: Float }
```

```ts
export type Point = {x: number; y: number};
export declare function Point(value: {x: number; y: number}): Point;
```

TypeScript is structurally typed, so this ordinary boundary face cannot preserve
Hexagon's nominal distinction. Hexagon enforces the identity within Hexagon code while
keeping the external representation honest.

## Summary

- record fields give compound data useful names;
- a structural record's type is determined by its fields, regardless of field order;
- inferred field access can accept records with additional fields;
- row polymorphism is the name for flexibility over unmentioned fields;
- record annotations are closed unless they contain `...`;
- spread updates replace existing fields and produce a new record;
- `{ field }` is shorthand for `{ field = field }` in value and pattern positions;
- `record` creates a nominal type with an uppercase constructor;
- nominal-record updates preserve identity, while `{ ...value }` explicitly crosses to
  a structural record; and
- structural and nominal records are both plain JavaScript objects at runtime.

Records describe values that contain all their fields together. Unions, next, describe
values that can take one of several alternative shapes.
