# Implied types

An **implied type** is a type member of a constraint. Each instance fixes its answer for the complete subject. A **projection** asks for that answer. For example, `Key(Customer)` asks for the key type supplied by the `Entity` instance for `Customer`.

```hexagon
constraint Entity<a> =
    type Key
    key(value: a) -> Key

record Customer = {id: Nat, name: String}

honor Entity<Customer> =
    type Key = Nat
    key(customer) = customer.id

record Versioned(a) = {version: Nat, value: a}

honor<a: Entity> Entity<Versioned(a)> =
    type Key = (Key(a), Nat)
    key(row) = (key(row.value), row.version)
```

For a customer with identifier 42, versions 3 and 7 have keys `(42, 3)` and `(42, 7)`. Both have type `(Nat, Nat)`. A storage operation accepting any entity can accept the versioned row itself. Determining the key type evaluates no row and invokes no function.

## Names and owners

Write `type` followed by an uppercase name in a [constraint declaration](constraints.md#declarations). The member takes no parameters of its own. It has no default. A constraint declaring just an implied type has one required member.

Identify a projection by its declaring constraint, its type member and the complete owner type. In the declaration, bare `Key` denotes the type member on the subject, including in signatures preceding the member. In an instance's function bindings the corresponding bare name denotes its binding on the instance subject. These local uses do not introduce module-level types.

On the right of an instance type equation, resolve type names without the local bindings of that instance's type members. In `type Item = Item` the left name specifies the member and the right name can denote a record called `Item`. Reject an unbound right name. An explicit projection on the complete instance subject fails the [equation rule](#instance-equations).

Write `Entity.Key(a)` to name the member and give its owner explicitly. The constraint may itself be module-qualified. The short form `Key(a)` is available when the name unambiguously denotes one accessible implied member and no ordinary type constructor or alias of that name is in scope. An ordinary type keeps its name. Require qualification for competing implied members. Do not use the possible instances of `a` to choose a declaration.

Every projection requires evidence that its owner honours the declaring constraint. Record that obligation before reducing the answer. In particular a constant answer does not eliminate the need for evidence. Preserve the identities and dependencies of owners through aliases, including when checking [member requirements](constraints.md#member-requirements).

## Instance equations

Bind each implied type exactly once as `type Name = T` in the instance. Check the bindings under the instance parameters, premises and their bases. The type expression may use ordinary type construction and projections. After expanding transparent aliases and **before** reducing projections, the owner of each projection in the expression must be one of the instance head's direct formal type parameters. Check every occurrence, including under functions, nominal type arguments and products.

The following equations use mathematical notation. Assume the indicated members exist and the premises supply all required evidence.

| Equation | Decision |
| --- | --- |
| `Key(Customer) = Nat` | Accept a constant type. |
| `Item(Map(k, v)) = (k, v)` | Accept ordinary construction from parameters. |
| `Item(Labelled(c)) = Item(c)` | Accept delegation to a parameter. |
| `Key(Link(a, b)) = (Key(a), Key(b))` | Accept several projections. |
| `Key(Twice(a)) = (Key(a), Key(a))` | Accept repeated occurrences. |
| `Out(Reader(c)) = Iterable.Item(c)` | Accept a member of another constraint. |
| `Out(Reader(c)) = Key(Customer)` | Reject a closed owner in an equation. Write the answer directly. |
| `Item(Flat(c)) = Item(Item(c))` | Reject a computed owner in an equation. |
| `Item(Loop(c)) = Item(Loop(c))` | Reject a request on the instance itself. |

The rule applies even when the expression would happen to terminate. A ground instance has no parameter to project from. Mentioning a sibling type member on the complete subject cannot bypass this rule. Functions may use [nested projections](#requirements-on-answers).

### Public equations

When both the declaring constraint and the outer type are public, check the equation as a public type expression. Include opaque and built-in heads. Expand aliases and check every constituent before reduction or client substitution. Reject a private nominal name or private projection anywhere in the public expression, including a callback result or an argument of an opaque type. A conditional instance does not hide its equation.

For a private `Secret`, reject a public answer `Box(Secret)` even when `Box` is opaque. A public opaque type whose private representation contains `Secret` can itself be an answer. A public equation returning a formal parameter also permits a client to instantiate that parameter with its own private type. Apply the same visibility check to public type expressions using projections, including written requirement subjects.

## Reducing a projection

Reduce from the owner towards the answer.

1. Expand aliases, retain owner obligations and use independently established type equalities. With no independently established head, retain the projection.
2. On a known head use the [unique instance](instances.md#resolving-a-requirement). Check its premises on the actual arguments. A missing provider or impossible premise is an error. Carry any remaining parameter obligations with the answer.
3. Substitute those arguments into the instance equation. For each projection in that equation reduce on the corresponding argument. Construct the result. Equal requests share one answer.

Each recursive request introduced by an equation is on a strict part of the owner. The constructed answer may be larger. For a nested query written at a use site, apply the next written projection to the preceding answer. Never unfold a nominal type's fields to find its implied type.

For example, `Key(Versioned(Customer))` reduces to `(Key(Customer), Nat)` and then to `(Nat, Nat)`. From `Key(c) = Nat` alone infer no equation on `c`. Similarly, `String` and `Vector(Char)` can have the same item. Equality of projected answers does not identify their owners.

## Aliases and nominal data

```hexagon
record Snapshot(a, k) derives (Show) = {value: a, savedKey: k}
type Tracked(a) = Snapshot(a, Key(a))

let snapshot<a: Entity>(value: a): Tracked(a) =
    Snapshot({value, savedKey = key(value)})

record Entry = {previous: Tracked(Customer)}
```

A transparent alias can contain a projection on its parameter. Resolve names, arity and visibility at declaration. At each use expand the alias with its actual arguments and check the resulting obligations and restrictions in that context. An alias grants no evidence. Here `snapshot` has the required evidence for `a`. The derived `Show` instance for `Snapshot(a, k)` requires `Show` on `a` and `k`. When a caller displays a `Tracked(a)`, the second requirement is on `Key(a)`.

For every field of a [nominal record](records.md#nominal-records) and every slot of a [nominal union](sums.md#nominal-unions), establish projection evidence available at the declaration and reduce the expanded type completely to an ordinary type with no remaining projections. Ordinary type parameters may remain. Check before analysing recursion, variance or derivation, even for private components and declarations requesting no derivation. A nominal type gains no implicit bounds from its components.

In `Entry`, the earlier customer instance makes the field type `Snapshot(Customer, Nat)`. Reject both `record Saved(a) = {savedKey: Key(a)}` and `record History(a) = {previous: Tracked(a)}`. The open request remains in each. Use an ordinary key parameter as in `Snapshot` and express the relationship in a constrained function. In `record Employee = {manager: Option(Key(Employee))}` a later instance for `Employee` is unavailable. Write the key's type directly.

## Requirements on answers

```hexagon
let keyText<a: Entity, Key(a): Show>(value: a): String =
    key(value).show()
```

The owner comes from the argument. The declared `Show` bound on its rigid key supplies the method. Inferred code may instead call `show(key(value))` and acquire a requirement. Inferring a requirement on a flexible item does not make it a written bound for [method selection](methods.md#selecting-the-operation).

The owner of each request must be independently determined at the interface. Include the owner's constraint in inference. In a written signature it must follow from the environment, declared requirements and ordinary providers. For example, to display an item of an item, a function accepting `xs: c` can require `<c: Iterable, Item(c): Iterable, Item(Item(c)): Show>`. The first two obligations justify the successive projections. The last one permits display.

Reduce known projections and resolve requirements on known nominal heads. Retain outstanding requirements on their exact subjects, including [whole products](products.md#requirements-on-complete-products). Include variables needed by their evidence in [generalisation](foundations.md#generalisation-and-sharing). At instantiation substitute the same actual types throughout the signature and its requirements.

There is no written requirement `Item(c) = Int`. If a loop needs integers, specify an appropriate collection type or accept an operation obtaining the required value, as in `totalBy(xs, amount)`.

## Inference with unfinished owners

A **link** records a projection and the type of its answer while the owner remains unsettled. Keep the link even if another equation determines that answer. The link is a pending check on the eventual owner. It gives no permission to search for a matching owner.

### Ordinary equations and links

For each finite group of related decisions collect the [compulsory equalities](calls.md#compulsory-equality) and projection occurrences from the source and instantiated signatures. A directed conversion remains a separate use. Give each distinct initial request an answer position. Equivalent representations of the following calculation are permitted.

1. Solve ordinary equations on the available type structure, using the answer positions for requests. Decompose equal rigid heads, reject conflicting heads and enforce the ordinary occurs check. Apply the substitution to the owners as well as the answers. Merge requests for the same member on equal owners and equate their answers. Repeat to stability.
2. Using the same established facts for the whole round, check each original request against its answer position. For an established owner head, expand the defining instance equation. At each projection introduced by the expansion, look for an existing position for that member on the same owner **before** reducing it further. Use the position if present. Otherwise continue on the smaller owner, retaining an unresolved projection as a symbolic expression. Create no new position. Always check the defining request itself, even when its position has already supplied a type elsewhere. Keep the original links and evidence obligations.
3. Solve the resulting ordinary equations together. After a substitution or merger, repeat from step 1. For a position still open, a bare projection on an unsettled owner neither fixes the position nor competes with an independent definition. Keep its link. Use equalities from the whole group, including rigid answers fixed by the caller. [Reading a head](#reading-an-established-answer) for selection does not itself authorise substituting a circular definition in step 2.
4. For each remaining open position collect its distinct definitions from the equality class, excluding the bare links of step 3. Settle together all positions with exactly one definition whose right-hand side mentions no open position with a definition in this collection, including itself. Repeated copies count once. Keep other equations pending. Repeat ordinary solving after each productive group.

When a signature becomes available later, for example through [method selection](methods.md#selecting-the-operation), add its equalities and written requests to the group and continue from step 1. Give each request an answer position as at initial collection, even if the same request previously occurred only inside an instance expansion. Reuse an existing position when present. A projection introduced solely by instance expansion never allocates a position.

No elimination order may determine acceptance. Each source reference instantiates its selected signature once. A substitution removes an independent position. Repeating an obligation without new information cannot restart the calculation. If progress stops, retain pending obligations until the applicable deadline. A blocked relationship may have solutions. It never justifies guessing one or retrying an earlier typing decision.

For example, consider the compulsory equation `c = Vector(Item(c))`. First solve `c = Vector(t)` and keep the link `t = Item(c)`. Reduction gives `t = t`. The solution is `Vector(t)` for arbitrary `t`. In contrast, `c = Vector(c)` fails the ordinary occurs check. With `Item(Labelled(t)) = Item(t)`, the analogous `c = Labelled(Item(c))` leaves `t = Item(t)`. The remaining condition cannot be published as an ordinary unconstrained variable.

Suppose instead that instance expansion produces `x = Box(Item(y))` and `y = Fixed(Item(x))`, with `Item(Box(a)) = a` and `Item(Fixed(a)) = Int`. Assume neither inner request has an answer position. Both definitions depend on the other. Neither may be chosen first to settle the cycle. If no independent fact intervenes, reject at the deadline in either order. The annotation `x: Box(Int)` suffices.

If an instantiated signature in the group also supplies a position `p` for `Item(y)`, the first equation instead gives `x = Box(p)`. Substitution gives `y = Fixed(p)`. Checking the retained link gives `p = Int`. The same reasoning applies when the inner requests occur directly in the initial equations.

For example, let `Box.peer` take `Box(a)` and `c` and return `Item(c)` under `c: Iterable`. Suppose the two values have types `x` and `y` above and the second argument matches by equality. Both `Box.peer(first, second)` and `first.peer(second)` supply the position for `Item(y)`. In the latter case the visible `Box` head suffices to select `peer` before its signature contributes that position. Both calls return `Int`.

The same rule applies when the receiver contributes no equation on `x`. A method on an independently known `Catalogue` taking the same second argument and returning `Item(c)` supplies the position through `catalogue.peer(second)` alone.

### Reading an established answer

Use facts independently available to the decision being made. A committed answer holds at every equal occurrence, including inside constructed types. A conversion at a particular use never changes the answer elsewhere. Reading a fact preserves the obligation to check it when the owner becomes known.

Follow a request through established answers and their reductions until the required outer head is visible or only an unresolved or caller-fixed request remains. For a component lookup continue at that component. An answer may contain open parts. Account for independent forms of the same answer together. Check for incompatible results even when one form directly supplies a head.

| Available facts | Reading `Item(Item(d))` |
| --- | --- |
| `Item(d) = Vector(Item(c))`, with `c` rigid | The caller's `Item(c)`, including its written bounds |
| `Item(d) = Vector((Nat, Item(e)))`, with `e` open | A pair with first component `Nat` |
| `Item(d) = Vector(Item(e))` and `Item(e) = Nat` | `Nat` |
| `Item(d) = Vector(Nat)` and `Item(Item(d)) = Vector(Int)` | Reject the conflicting heads |

An outer constructor written directly in an established answer is visible even if a component depends on the answer itself. In the preceding circular example, `x` exposes `Box` and `y` exposes `Fixed`. If `x.seal()` selects a unique method with receiver `Box(Int)`, checking the receiver supplies the missing component equation. Retain both original checks. A cycle consisting solely of requests with no independently visible constructor supplies no head.

For example, with `Item(Grow(a)) = Grow(Item(a))`, the obligation `p = Grow(Item(p))` cannot justify an unbounded series of new requests on `p`. Repeatedly projecting both sides would generate ever deeper terms without independent information.

For a finite head lookup, keep the established equalities and their subterms fixed. Consider equality classes, merging identical requests and decomposing matching rigid heads. Follow independently supported forms along the enclosing chain of projections. On a single path use the same answer class again only with strictly fewer surrounding projections. Stop a repeated query on that path. Each first use consumes one of finitely many available classes. Each reuse decreases its remaining depth. Reading a head creates no new independent equality or choice. A newly established fact from outside the lookup can resume the waiting decision.

For example, suppose `Item(d) = Labelled(d)` and the wrapper delegates to its argument. In `Item(Item(d))`, using the answer for `Item(d)` first gives `Item(Labelled(d))`. Delegation gives `Item(d)` again. This time there is no surrounding projection. Use the answer again to obtain `Labelled(d)`.

### Calls and choices

Use the [callback decision rules](callbacks.md#choosing-a-type) and the [numeric receiver rule](methods.md#numeric-receivers). Gather independent facts from all participating positions before committing. Check feedback excluded from that decision at the chosen type without retrying. In particular, the answer position must survive long enough for an eligible whole numeral to settle at `Nat`.

Suppose `walk` accepts `(Item(d), Item(d) -> d)` and returns `d` for `d: Iterable`. In `walk(1, x => x.digits())`, assume no independent fact requires another type. The result of `digits` depends on its receiver. Choose `Nat` for the item, resolve the operation and check that the actual collection has that item. A conflicting return fails.

For a nested example assume `first` yields the item of a nonempty collection, `batches(xs)` has item `Vector(Item(c))` for `xs: c`, and `followRows` takes `(Item(d), Item(Item(d)) -> d)` with `d: Iterable` and `Item(d): Iterable`.

```hexagon
let trail<c: Iterable, Item(c): Show>(xs: c, follow: String -> Vector(Vector(Item(c)))) =
    followRows(first(batches(xs)), row => follow(row.show()))
```

The independent first input gives the batch shape. The row is the caller's `Item(c)` and its written bound supplies `show`. Check the callback return against that information. Do not require the return before checking the lookup it depends on.

Suppose `totalBy` accepts a collection `c` and an operation `Item(c) -> Int`. An existing function `twice: Int -> Int` independently requires integer items. A stored natural vector can supply a permitted integer view under the [stored-value rules](fundamental-types.md#widening-stored-values). A range of fixed natural items cannot. With `x => twice(x)`, the fresh callback can instead convert each natural in its body.

Delegation grants no implicit conversion through a nominal wrapper. A fresh wrapper can use an eligible vector view during [construction](callbacks.md#constructor-destinations). Storing the wrapper first removes that opportunity.

### Sharing and publication

After substitution, ordinary decomposition and merging identical requests, inspect each remaining equation. If it involves any variable shared with the enclosing definition, keep all its open variables shared. Repeat until stable. Carry the obligation outwards. This sharing rule works in both directions. Determination continues to work only from owner to answer.

```hexagon
let found(x, xs) =
    let has(items) = hasAny(items, x)
    has(xs)
```

Assume `hasAny` compares its second argument with items of its first. The item of the local collection is the captured type of `x`. Keep the local owner shared too. Its use with `xs` then permits `found<c: Iterable, Item(c): Eq>(x: Item(c), xs: c): Bool`. Generalising the local owner alone would require a separate equality predicate. The same rule applies if two helpers leave `Item(d) = Item(e)` on a component of a shared pair. An unrelated local variable remains eligible.

At publication check each entry point separately. Start with the fixed environment and independent names recoverable from the ordinary parameters and result. Stop at unresolved projections when looking for independent names. A dependent answer does not become a root by appearing in a parameter.

Follow links forward. Each additional answer must be fresh, have a single definition after merging and be determined by already expressible owners. Write it as its projected type. Retain required evidence. Reject a remaining unsupported cycle, a required concrete shape on an open answer or an equality between independent requests that cannot be expressed in the interface. Report the unresolved relationship and the owner whose type would settle it. Apply the [ordinary default restrictions](foundations.md#determination-and-local-defaults) throughout.
