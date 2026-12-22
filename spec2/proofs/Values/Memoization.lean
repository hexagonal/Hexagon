import Values.Derived
import Values.Caching

/- The cached body takes only the key. A caller computes that key on
each request, including hits. -/
namespace Joint
open Caching
variable {L R K V E O S : Type}

def direct (key : R → Answer K E) (f : K → Answer V E) (x : R) : Answer V E :=
  match key x with
  | .ok k => f k
  | .fault e => .fault e
  | .diverge => .diverge

def request (s : K → K → Bool) (key : R → Answer K E) (f : K → Answer V E)
    (x : R) (m : Table K V) : Answer V E × Table K V :=
  match key x with
  | .ok k => call s f k m
  | .fault e => (.fault e,m)
  | .diverge => (.diverge,m)

-- Any valid warm table works. An unsuccessful computation adds no entry.
theorem one {s : K → K → Bool} (cmp : ∀ x y, s x y = true ↔ x = y)
    (key : R → Answer K E) (f : K → Answer V E) (x : R)
    (m : Table K V) (valid : Valid f m) :
    (request s key f x m).1 = direct key f x ∧
    Valid f (request s key f x m).2 ∧
    ((∀ v, direct key f x ≠ .ok v) → (request s key f x m).2 = m) := by
  have h : Sound s f := fun i j k => congrArg f ((cmp i j).mp k)
  unfold request direct
  cases key x with
  | ok k => exact correct h k valid
  | fault | diverge => exact ⟨rfl,valid,fun _ => rfl⟩

-- The next request can depend on all previous results. The client
-- may catch a fault and continue. Divergence stops the run. S can
-- include a script of responses and O a sequence of emitted events.
inductive Trace (V E O S : Type) where
  | done (state : S)
  | stuck
  | step (answer : Except E V) (event : O) (rest : Trace V E O S)

def drive {M : Type} (next : S → R) (use : S → Except E V → O × S)
    (invoke : R → M → Answer V E × M) : Nat → S → M → Trace V E O S
  | 0, w, _ => .done w
  | n+1, w, m =>
    let r := invoke (next w) m
    let resume := fun a =>
      let u := use w a
      Trace.step a u.1 (drive next use invoke n u.2 r.2)
    match r.1 with
    | .ok v => resume (.ok v)
    | .fault e => resume (.error e)
    | .diverge => .stuck

def uncached (key : R → Answer K E) (f : K → Answer V E) (x : R) (_ : Unit) :=
  (direct key f x, ())

theorem simulation {s : K → K → Bool} (cmp : ∀ x y, s x y = true ↔ x = y)
    (key : R → Answer K E) (f : K → Answer V E)
    (next : S → R) (use : S → Except E V → O × S)
    (n : Nat) (w : S) (m : Table K V) (valid : Valid f m) :
    drive next use (request s key f) n w m =
      drive next use (uncached key f) n w () := by
  induction n generalizing w m with
  | zero => rfl
  | succ n ih =>
    obtain ⟨h,v,_⟩ := one cmp key f (next w) m valid
    simp only [drive,uncached,h]
    cases direct key f (next w) with
    | ok | fault => exact congrArg _ (ih _ _ v)
    | diverge => rfl

-- This theorem does not ask the caller for a proof of
-- compatibility, a comparison, or a Same instance on R, V, E, O or S.
theorem adaptive [DecidableEq L] (key : R → Answer (Derived.Data L) E)
    (f : Derived.Data L → Answer V E)
    (next : S → R) (use : S → Except E V → O × S) (n : Nat) (w : S) :
    drive next use (request Derived.same key f) n w [] =
      drive next use (uncached key f) n w () :=
  simulation Derived.exact key f next use n w [] (by simp [Valid])

namespace Queue
-- Model the logical contents of a vector by its finite list of elements.
-- Each element can be an arbitrarily nested finite derived value.
abbrev Items (L : Type) := List (Derived.Data L)
structure TwoLists (L : Type) where
  front : Items L
  back : Items L

def items (q : TwoLists L) : Items L := q.front ++ q.back.reverse
def extract (q : TwoLists L) : Answer (Items L) E := .ok (items q)

theorem client [DecidableEq L] (f : Items L → Answer V E)
    (next : S → TwoLists L) (use : S → Except E V → O × S) (n : Nat) (w : S) :
    drive next use (request Derived.sames extract f) n w [] =
      drive next use (uncached extract f) n w () :=
  simulation Derived.exacts extract f next use n w [] (by simp [Valid])

-- Prove actual reuse. After a successful first miss, the second
-- lookup hits and the table remains the original singleton.
theorem reuse [DecidableEq L] (a b : TwoLists L) (k : items a = items b)
    (f : Items L → Answer V E) (v : V) (success : f (items a) = .ok v) :
    let m := (request Derived.sames extract f a []).2
    m = [(items a,v)] ∧ find Derived.sames (items b) m = some v ∧
    request Derived.sames extract f b m = (.ok v,m) := by
  have hit := (Derived.exacts (items b) (items a)).mpr k.symm
  simp [request,extract,call,find,success,hit]

open Derived.Data
def a : TwoLists Nat := ⟨[leaf 1,leaf 2,leaf 3],[]⟩
def b : TwoLists Nat := ⟨[leaf 1],[leaf 3,leaf 2]⟩
def other : TwoLists Nat := ⟨[leaf 1],[leaf 2,leaf 3]⟩
def fields (x y : TwoLists Nat) :=
  Derived.sames x.front y.front && Derived.sames x.back y.back
def size (x : Items Nat) : Answer Nat Unit := .ok x.length

theorem exampleHit :
    fields a b = false ∧ items a = items b ∧
    find Derived.sames (items b) (request Derived.sames extract size a []).2 = some 3 :=
  ⟨rfl,rfl,(reuse a b rfl size 3 rfl).2.1⟩

#guard !fields a b
#guard Derived.sames (items a) (items b)
#guard !Derived.sames (items a) (items other)
#guard find Derived.sames (items other) (request Derived.sames extract size a []).2 == none
end Queue
end Joint
