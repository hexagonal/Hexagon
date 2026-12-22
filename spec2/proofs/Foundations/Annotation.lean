import Foundations.Bounds
namespace Annotation
open Visible Shape FixedSource

-- Add an annotation that is compatible with at least one old typing.
-- It can force new equalities, but cannot invent a proper conversion.
theorem compatibleEdge {w : Relation} {facts more : Equations} {s t : Shape}
    {θ ρ : Sub} (old : act θ s = act θ t ∨ permitted w facts s t)
    (first : solves θ (facts ++ more)) (second : solves ρ (facts ++ more)) :
    (act ρ s = act ρ t ∨ permitted w (facts ++ more) s t) ↔
    (act ρ s = act ρ t ∨ permitted w facts s t) := by
  constructor
  · rintro (e | ⟨i,j,a,b,_⟩)
    · exact .inl e
    · rcases old with same|ok
      · rw [a θ first,b θ first] at same
        exact .inl ((a ρ second).trans (same.trans (b ρ second).symm))
      · exact .inr ok
  · rintro (e | ⟨i,j,a,b,yes⟩)
    · exact .inl e
    · exact .inr ⟨i,j,fun τ h => a τ ((appendEq _ _ _).mp h).1,
        fun τ h => b τ ((appendEq _ _ _).mp h).1,yes⟩

theorem restricts {w : Relation} {facts more edges : Equations} {θ : Sub}
    (old : legal w facts edges θ) (matchesOld : solves θ more) (ρ : Sub) :
    legal w (facts ++ more) edges ρ ↔ legal w facts edges ρ ∧ solves ρ more := by
  have first := (appendEq θ facts more).mpr ⟨old.1,matchesOld⟩
  have same (second : solves ρ (facts ++ more)) :
      fits w (facts ++ more) ρ edges ↔ fits w facts ρ edges := by
    have hold := old.2
    clear old
    induction edges with
    | nil => rfl
    | cons p es ih =>
      obtain ⟨s,t⟩ := p
      exact and_congr (compatibleEdge hold.1 first second) (ih hold.2)
  constructor
  · rintro ⟨h,f⟩
    obtain ⟨p,q⟩ := (appendEq _ _ _).mp h
    exact ⟨⟨p,(same h).mp f⟩,q⟩
  · rintro ⟨⟨p,f⟩,q⟩
    have h := (appendEq _ _ _).mpr ⟨p,q⟩
    exact ⟨h,(same h).mpr f⟩

theorem restatement {w : Relation} {facts more edges : Equations} {θ : Sub}
    (ok : legal w facts edges θ)
    (entailed : ∀ δ, legal w facts edges δ → solves δ more)
    (face t : Shape) :
    denotes w (facts ++ more) edges face t ↔ denotes w facts edges face t := by
  apply exists_congr
  intro ρ
  rw [restricts ok (entailed θ ok)]
  exact and_congr_left fun _ => ⟨And.left,fun h => ⟨h,entailed _ h⟩⟩

-- An impossible old body would make entailment vacuous.
-- Tag 0 is Nat, 1 is Int. The new header intentionally changes the program.
open Twice
def asInt : Equations := [(hole 0,I)]
def asNat : Equations := [(hole 1,N)]
theorem changed :
    ¬ (∃ ρ, legal widen [] edges ρ ∧ solves ρ (asInt ++ asNat)) ∧
    denotes widen (asInt ++ asNat) edges face (signature I N I) := by
  refine ⟨?_,witness.1⟩
  rintro ⟨ρ,h,k⟩
  have p : ρ 1 = ρ 0 := ((openBody _).mp h).2
  have q : ρ 0 = I := k.1
  have r : ρ 1 = N := k.2.1
  rw [q,r] at p
  contradiction

-- Composition gives a genuine family of interfaces. Slots 0,1 carry
-- f's result and g's input. Slots 2,3 are arbitrary outside types.
def composed (s t a b : Shape) :=
  arrow (pair (arrow a s) (pair (arrow t b) a)) b
def chain := composed (hole 0) (hole 1) (hole 2) (hole 3)
def bridge : Equations := [(hole 0,hole 1)]
def pinned : Equations := [(hole 0,N),(hole 1,I)]
theorem polymorphic (a b : Shape) :
    denotes widen pinned bridge chain (composed N I a b) ∧
    ¬ denotes widen [] bridge chain (composed N I a b) := by
  constructor
  · let ρ : Sub := fun i => match i with
      | 0 => N | 1 => I | 2 => a | _ => b
    have c : permitted widen pinned (hole 0) (hole 1) :=
      ⟨0,1,fun _ h => h.1,fun _ h => h.2.1,rfl⟩
    exact ⟨ρ,⟨⟨rfl,rfl,trivial⟩,.inr c,trivial⟩,rfl⟩
  · rintro ⟨ρ,h,t⟩
    have e : ρ 0 = ρ 1 := h.2.1.resolve_right (noPin [] 0 ⟨hole,trivial,rfl⟩ _)
    simp [chain,composed,N,I,arrow,pair,act,e] at t
    grind

-- Giving lift the fixed interface Nat -> Int recovers precisely the
-- same family by ordinary argument matching without the callback headers.
theorem viaLift (t : Shape) :
    denotes widen pinned bridge chain t ↔
    ∃ ρ, solves ρ pinned ∧ act ρ chain = t := by
  have c : permitted widen pinned (hole 0) (hole 1) :=
    ⟨0,1,fun _ h => h.1,fun _ h => h.2.1,rfl⟩
  simp [denotes,legal,bridge,fits,c]
end Annotation
