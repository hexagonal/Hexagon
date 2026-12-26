import Std
namespace SumViews

-- Only normal results participate in coverage. The relation can be empty at
-- some inputs and makes no assumption that the source type is inhabited.
variable {X Y : Type}

def Covers (read : X → Y → Prop) (accepts : Y → Prop) :=
  ∀ x y, read x y → accepts y

theorem normal_coverage (read : X → Y → Prop) (accepts : Y → Prop)
    (all : ∀ y, accepts y) : Covers read accepts :=
  fun _ y _ => all y

-- Quantify over arbitrary acceptance predicates to make the converse exact.
theorem precise_for_all (read : X → Y → Prop) :
    (∀ p, Covers read p ↔ ∀ y, p y) ↔ (∀ y, ∃ x, read x y) := by
  constructor
  · intro h
    exact (h (fun y => ∃ x, read x y)).mp (fun x _ ok => ⟨x,ok⟩)
  · intro onto p
    refine ⟨?_, normal_coverage read p⟩
    intro cov y
    obtain ⟨x,h⟩ := onto y
    exact cov x y h

-- An index selects a case and its payload type. Sigma is the tagged sum.
-- No finite bound on the number of cases is needed by this argument.
theorem cases_cover {I : Type} {P : I → Type} (accept : (i : I) → P i → Prop) :
    (∀ y : Sigma P, accept y.1 y.2) ↔ ∀ i p, accept i p :=
  ⟨fun h i p => h ⟨i,p⟩, fun h y => h y.1 y.2⟩

-- Total examples on abstract values. E and T need no equality operations.
variable {E T : Type}
abbrev Contact (E T : Type) := Option E × Option T
inductive Channels (E T : Type) where
  | neither | emailOnly (e : E) | phoneOnly (p : T) | both (e : E) (p : T)
inductive Route (E T : Type) where
  | unreachable | byEmail (e : E) | byPhone (p : T)

def channels : Contact E T → Channels E T
  | (none, none) => .neither
  | (some e, none) => .emailOnly e
  | (none, some p) => .phoneOnly p
  | (some e, some p) => .both e p
def contact : Channels E T → Contact E T
  | .neither => (none, none)
  | .emailOnly e => (some e, none)
  | .phoneOnly p => (none, some p)
  | .both e p => (some e, some p)

theorem restore_contact (c : Contact E T) : contact (channels c) = c := by
  cases c with | mk e p => cases e <;> cases p <;> rfl
theorem restore_channels (y : Channels E T) : channels (contact y) = y := by
  cases y <;> rfl

def prefer : Channels E T → Route E T
  | .neither => .unreachable
  | .emailOnly e | .both e _ => .byEmail e
  | .phoneOnly p => .byPhone p
def route (c : Contact E T) := prefer (channels c)
def minimal : Route E T → Contact E T
  | .unreachable => (none,none)
  | .byEmail e => (some e,none)
  | .byPhone p => (none,some p)

theorem every_route (r : Route E T) : route (minimal r) = r := by
  cases r <;> rfl

-- Even a builder allowed to fail on arbitrary inputs cannot rebuild a
-- discarded phone number. This is precisely the newly settled direction.
theorem no_route_builder (e : E) (p : T) :
    ¬ ∃ build : Route E T → Option (Contact E T),
        ∀ c, build (route c) = some c := by
  rintro ⟨build, ok⟩
  have x : build (.byEmail e) = some (some e, none) := ok (some e, none)
  have y : build (.byEmail e) = some (some e, some p) := ok (some e, some p)
  have := x.symm.trans y
  simp at this

-- Opposite example. A correct builder can coexist with unreachable cases.
inductive Parity where
  | even (n : Nat)
  | odd (n : Nat)
def parity (n : Nat) : Parity := if n % 2 = 0 then .even n else .odd n
def value : Parity → Nat
  | .even n | .odd n => n
theorem restores_but_misses :
    (∀ n, value (parity n) = n) ∧ ¬ ∃ n, parity n = .odd 2 := by
  constructor
  · intro n
    unfold parity
    split <;> rfl
  · rintro ⟨n,h⟩
    unfold parity at h
    split at h
    · contradiction
    · cases h
      contradiction

-- Finite queues modelled by their element order.
variable {A : Type}
abbrev EndView (A : Type) := Option (A × List A)
def front : List A → EndView A
  | [] => none
  | x::xs => some (x,xs)
def prepend : EndView A → List A
  | none => []
  | some (x,xs) => x::xs
def turn (s : EndView A) := s.map (fun (x,xs) => (x,xs.reverse))
def back (q : List A) := turn (front q.reverse)
def append (s : EndView A) := (prepend (turn s)).reverse

theorem front_restore (q : List A) : prepend (front q) = q := by cases q <;> rfl
theorem front_parts (s : EndView A) : front (prepend s) = s := by cases s <;> rfl
theorem turn_twice (s : EndView A) : turn (turn s) = s := by
  cases s <;> simp [turn]
theorem back_restore (q : List A) : append (back q) = q := by
  simp only [append,back,turn_twice,front_restore,List.reverse_reverse]
theorem back_parts (s : EndView A) : back (append s) = s := by
  simp only [append,back,List.reverse_reverse,front_parts,turn_twice]
theorem opposite_ends (x y : A) (h : x ≠ y) : front [x,y] ≠ back [x,y] := by
  intro he
  have eq : some (x,[y]) = some (y,[x]) := he
  exact h (congrArg Prod.fst (Option.some.inj eq))

end SumViews
