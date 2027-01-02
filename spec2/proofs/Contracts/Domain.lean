import Contracts.Slots
import EffectInference.Recur
namespace Dep.Review
variable {n : Nat}
-- A closed function in a slot, one axis, after fixing captures or reserving
-- common full-domain coordinates for them. Only the fresh caps may vary.
structure Port (n : Nat) where
  admits : Env n
  effect : Code n

def Port.view (p : Port n) : Slots.Fn n := ⟨p.admits,p.effect.run⟩
def under (p q : Port n) := Slots.fitsAs p.view q.view
def compare (p q : Port n) :=
  ((List.finRange n).all fun i => !q.admits i || p.admits i) &&
    test .read p.effect q.effect q.admits
def sharedOK (p q : Port n) := compare p q && compare q p

theorem comparison (p q : Port n) : compare p q ↔ under p q := by
  simp only [compare,Bool.and_eq_true,List.all_eq_true,List.mem_finRange,forall_const,
    Bool.or_eq_true,Bool.not_eq_true',test_iff,respects,under,Slots.fitsAs,Slots.le,Port.view]
  exact and_congr (forall_congr' fun _ => by grind) Iff.rfl

theorem aliases (p q : Port n) : sharedOK p q ↔ p.admits = q.admits ∧
    ∀ x, Slots.le x p.admits → p.effect.run x = q.effect.run x := by
  rw [sharedOK,Bool.and_eq_true,comparison,comparison]
  exact Slots.shared _ _

theorem noEscape {p q : Port n} (a : sharedOK p q) {x : Env n}
    (call : Slots.le x q.admits) (bare : q.effect.run x = false) :
    Slots.le x p.admits ∧ p.effect.run x = false := by
  obtain ⟨e,h⟩ := (aliases _ _).mp a
  rw [← e] at call
  exact ⟨call,(h _ call).trans bare⟩

-- Open construction. This join is for producers before commitment only.
def merge (p q : Port n) : Port n :=
  ⟨cap p.admits q.admits,
    encode (fun x => p.effect.run x || q.effect.run x)⟩

theorem merged (p q : Port n) (x : Env n) :
    (merge p q).effect.run x = (p.effect.run x || q.effect.run x) := by
  apply congrFun
  apply reconstruct
  intro a b
  simp only [codeAdd p.effect a b,codeAdd q.effect a b]
  grind

theorem lub (a b u : Port n) : under (merge a b) u ↔ under a u ∧ under b u := by
  simp only [under,Slots.fitsAs,Slots.le,Port.view,merged,Bool.or_eq_true]
  change ((∀ i, u.admits i → (a.admits i && b.admits i) = true) ∧ _) ↔ _
  simp only [Bool.and_eq_true]
  grind

def gather (initial : Port n) (xs : List (Port n)) := xs.foldl merge initial
theorem allProducers (a u : Port n) (xs : List (Port n)) :
    under (gather a xs) u ↔ under a u ∧ ∀ b ∈ xs, under b u := by
  induction xs generalizing a with
  | nil => simp [gather]
  | cons b bs ih =>
    change under (gather (merge a b) bs) u ↔ _
    rw [ih,lub]; simp [and_assoc]

theorem self (a : Port n) : under a a := ⟨fun _ => id,fun _ _ => id⟩

theorem reordered (a : Port n) (xs ys : List (Port n))
    (h : ∀ x, x ∈ xs ↔ x ∈ ys) : sharedOK (gather a xs) (gather a ys) := by
  rw [sharedOK,Bool.and_eq_true,comparison,comparison]
  have e : ∀ u, under (gather a xs) u ↔ under (gather a ys) u := by
    intro u; rw [allProducers,allProducers]; simp [h]
  exact ⟨(e _).mpr (self _),(e _).mp (self _)⟩

-- Any one required closed alias must constrain every other alias.
def accepts (a : Port n) (xs : List (Port n)) (d : Env n) :=
  Slots.le d (gather a xs).admits
theorem possible (a : Port n) (xs : List (Port n)) (d : Env n) :
    accepts a xs d ↔ ∃ u, under (gather a xs) u ∧ Slots.le d u.admits := by
  constructor
  · exact fun h => ⟨_,self _,h⟩
  · rintro ⟨u,h,e⟩
    exact fun i v => h.1 i (e i v)

def own : Port 1 := ⟨allOn,encode (fun x : Env 1 => x 0)⟩
def shy : Port 1 := ⟨zero,encode (fun _ => false)⟩
def saver : Port 1 := ⟨allOn,encode (fun _ => true)⟩
theorem clients :
    under own own ∧ under own saver ∧ under own shy ∧
    ¬ sharedOK own saver ∧ ¬ sharedOK own shy ∧ ¬ sharedOK saver shy ∧
    ¬ accepts own [shy] allOn := by
  rw [← comparison,← comparison,← comparison,accepts]
  refine ⟨by decide,by decide,by decide,by decide,by decide,by decide,?_⟩
  exact fun f => Bool.false_ne_true (f 0 rfl)
end Dep.Review
