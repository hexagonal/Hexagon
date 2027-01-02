import Contracts.Domain

namespace Dep.Schema
open Review
variable {n : Nat}

-- One dimension, one resolved arrow, aligned invocation inputs. No equality
-- of effect summaries outside the domain promised by the old field.
theorem chain {p q r : Port n} (pq : under p q) (qr : under q r) : under p r :=
  ⟨fun i h => pq.1 i (qr.1 i h),
   fun x h t => qr.2 x h (pq.2 x (fun i b => qr.1 i (h i b)) t)⟩

-- Every client that could use the original contract can still use the value.
-- Conversely the original contract is itself a client requirement.
theorem allClients (new old : Port n) :
    compare new old ↔ ∀ want, under old want → under new want := by
  rw [comparison]
  exact ⟨fun h _ => chain h, fun h => h _ (self old)⟩

-- Clients see exactly this contract even for a strictly better implementation.
-- Check the actual installed port against it at every allowed invocation.
theorem preservesCalls {new old : Port n} (ok : compare new old)
    (x : Env n) (allowed : Slots.le x old.admits) :
    Slots.le x new.admits ∧ (new.effect.run x → old.effect.run x) := by
  have h := (comparison _ _).mp ok
  exact ⟨fun i v => h.1 i (allowed i v),h.2 _ allowed⟩

-- A schema assigns a type-specific predicate to each position, for instance
-- two independent axis checks, a whole nested contract, or an invariant slot.
-- This formulation also permits distinct types and unknown sibling fields.
variable {ι : Type} {V : ι → Type}
def conforms (r : ∀ i, V i) (s : ∀ i, V i → Prop) := ∀ i, s i (r i)

section
variable [DecidableEq ι]
def writeAt (r : ∀ i, V i) (i : ι) (v : V i) (j : ι) : V j :=
  if e : i = j then e ▸ v else r j

theorem readBack (r : ∀ i, V i) (i : ι) (v : V i) :
    writeAt r i v i = v := by simp [writeAt]

theorem frame (r : ∀ i, V i) (i : ι) (v : V i) (j : ι) (h : i ≠ j) :
    writeAt r i v j = r j := by simp [writeAt,h]

theorem editIff {r : ∀ i, V i} {s : ∀ i, V i → Prop} (ok : conforms r s)
    (i : ι) (v : V i) : conforms (writeAt r i v) s ↔ s i v := by
  constructor
  · intro h
    simpa only [readBack] using h i
  · intro h j
    by_cases eq : i = j
    · subst j; simpa only [readBack]
    · rw [frame _ _ _ _ eq]; exact ok j

theorem overwrite (r : ∀ i, V i) (i : ι) (a b : V i) :
    writeAt (writeAt r i a) i b = writeAt r i b := by
  funext j
  by_cases eq : i = j
  · subst j; simp only [readBack]
  · simp only [frame _ _ _ _ eq]

-- An arbitrary sequence of edits checked against ONE schema.
inductive Edited (s : ∀ i, V i → Prop) (r : ∀ i, V i) : (∀ i, V i) → Prop where
  | start : Edited s r r
  | step {t} (prev : Edited s r t) (i : ι) (v : V i) (ok : s i v) :
      Edited s r (writeAt t i v)

theorem repeated {s : ∀ i, V i → Prop} {r t : ∀ i, V i}
    (ok : conforms r s) (steps : Edited s r t) : conforms t s := by
  induction steps with
  | start => exact ok
  | step _ i v h ih => exact (editIff ih i v).mpr h

-- Concrete bridge to the sound and complete port test above.
theorem rowPort {r s : ι → Port n} (ok : ∀ j, under (r j) (s j))
    (i : ι) (v : Port n) :
    (∀ j, under (writeAt (V:=fun _ => Port n) r i v j) (s j)) ↔ compare v (s i) := by
  rw [comparison]
  exact editIff (s:=fun j a => under a (s j)) ok i v
end

-- Genuine strictness, not equality or comparison of the two maxima.
-- own follows its argument. saver acts even at zero. shy accepts only silence.
theorem strictFits :
    compare own saver ∧ ¬ compare saver own ∧
    own.effect.run allOn = saver.effect.run allOn ∧
    own.effect.run zero ≠ saver.effect.run zero ∧
    ¬ compare shy own ∧ compare own shy := by decide

def action (b : Bool) : Port 0 := ⟨zero,⟨b,zero⟩⟩
theorem constantAction (a b : Bool) : compare (action a) (action b) ↔ (a → b) := by
  cases a <;> cases b <;> decide

-- World and failure cannot pay for one another.
theorem dimensions :
    ¬ (compare (action true) (action false) ∧ compare (action false) (action true)) ∧
    ¬ (compare (action false) (action true) ∧ compare (action true) (action false)) := by
  decide
end Dep.Schema
