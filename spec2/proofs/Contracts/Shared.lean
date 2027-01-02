import Contracts.Schema
namespace Dep.Schema
open Review
variable {n : Nat}

-- A type variable shared by producers. After ordinary type equality a
-- common port must cover all their behaviours on its admitted domain.
def covers (old : Port n) (xs : List (Port n)) (u : Port n) :=
  under old u ∧ ∀ x ∈ xs, under x u

theorem principalCommon (old : Port n) (xs : List (Port n)) :
    covers old xs (gather old xs) ∧
    ∀ u, covers old xs u → under (gather old xs) u :=
  ⟨(allProducers _ _ _).mp (self _),fun _ => (allProducers _ _ _).mpr⟩

-- Exact criterion for retaining the original interface. Works also for
-- more than two producers and for a replacement that ignores the old value.
theorem unchanged (old : Port n) (xs : List (Port n)) :
    sharedOK (gather old xs) old ↔ ∀ x ∈ xs, compare x old := by
  rw [sharedOK,Bool.and_eq_true,comparison,comparison,allProducers]
  simp only [comparison]
  exact ⟨fun h => h.1.2,fun h => ⟨⟨self _,h⟩,(principalCommon _ _).1.1⟩⟩

theorem directIff (old x : Port n) :
    sharedOK (merge old x) old ↔ compare x old := by
  simpa [gather] using unchanged old [x]

-- Requiring that a checked output fit the caller's old schema also recovers
-- the direct check when the producer group consists of these two arguments.
theorem checkedResult (old x : Port n) :
    compare (merge old x) old ↔ compare x old := by
  rw [comparison,comparison,lub]
  exact ⟨And.right,fun h => ⟨self _,h⟩⟩

-- The same criterion holds with a unique read/write anchor. No need to
-- install anchors at all shared variables.
theorem anchored (old : Port n) (xs : List (Port n)) :
    (∃ u, covers old xs u ∧ under u old) ↔ ∀ x ∈ xs, compare x old := by
  simp only [comparison]
  constructor
  · rintro ⟨u,c,h⟩ x m
    exact chain (c.2 x m) h
  · intro h; exact ⟨old,⟨self _,h⟩,self _⟩

-- Every supplier is checked against the already chosen common port.
-- The body can select the old field or the new one under that contract.
theorem genericBody (old x : Port n) :
    compare old (merge old x) ∧ compare x (merge old x) := by
  rw [comparison,comparison]
  exact (lub _ _ _).mp (self _)

theorem directionMatters :
    ¬ compare (action true) (action false) ∧
    compare (action true) (merge (action false) (action true)) ∧
    (merge (action false) (action true)).effect.run zero = true ∧
    compare (action false) (action true) ∧
    (merge (action true) (action false)).effect.run zero = true := by decide

-- An unrelated third supplier can change the contract even though the
-- immediate replacement is quiet.
theorem extraSupplier :
    compare (action false) (action false) ∧
    ¬ sharedOK (gather (action false) [action false,action true]) (action false) := by
  decide

-- Any policy seeing just the shared interface cannot recover which producer
-- supplied the old field. The quiet/loud pair and its reversal have equal joins.
theorem erasedDirection :
    ¬ ∃ accept : Port 0 → Prop, ∀ a b : Bool,
        accept (merge (action a) (action b)) ↔ compare (action b) (action a) := by
  rintro ⟨accept,h⟩
  have e : merge (action false) (action true) = merge (action true) (action false) := by
    rfl
  have t := (h true false).mpr (by decide)
  rw [← e] at t
  exact (by decide : ¬ compare (action true) (action false)) ((h false true).mp t)

-- Even if both arguments are still visible, the ordinary shared header
-- alone cannot require strict direction for set AND unrestricted common
-- collection for a choice of either supplier at the identical header.
theorem sameHeader :
    ¬ ∃ admit : Port 0 → Port 0 → Prop,
      (∀ a b, admit a b ↔ compare b a) ∧
      (∀ a b, covers a [b] (merge a b) → admit a b) := by
  rintro ⟨admit,strict,common⟩
  have t := common (action false) (action true) (principalCommon _ _).1
  exact (by decide : ¬ compare (action true) (action false)) ((strict _ _).mp t)

-- A genuine first stage fixes the interface. All later values are checked
-- against the result of that stage. A single producer is the special case [].
theorem staged (old x : Port n) :
    (∃ u, sharedOK u old ∧ compare x u) ↔ compare x old := by
  simp only [sharedOK,Bool.and_eq_true,comparison]
  constructor
  · rintro ⟨u,⟨h,_⟩,v⟩; exact chain v h
  · exact fun h => ⟨old,⟨self _,self _⟩,h⟩

-- A closed stage cannot express the full contract of an arbitrary input
-- by just its maximum effect. Test an actual higher-order case.
theorem strongerExample :
    ¬ compare saver own ∧ compare saver (merge own saver) ∧
    (merge own saver).effect.run zero = true ∧
    own.effect.run zero = false ∧ ¬ compare (merge own saver) own := by decide
end Dep.Schema
