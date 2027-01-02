import Contracts.Domain
namespace Dep.Chapters
open Slots
variable {n : Nat}

-- One effect axis. Rebase two consumer demands onto common coordinates.
-- A following ceiling retains its original visible-input mask.
structure Demand (n : Nat) where
  dom : Env n
  limit : Code n

def admits (d : Demand n) (g : Review.Port n) :=
  le d.dom g.admits ∧ ∀ x, le x d.dom → g.effect.run x → d.limit.run x

def normalized (c : Code n) : Env n := fun i => c.base || c.takes i

def narrow (a b : Demand n) : Demand n :=
  ⟨union a.dom b.dom, ⟨a.limit.base && b.limit.base,
    cap (normalized a.limit) (normalized b.limit)⟩⟩

theorem narrower (a b : Demand n) (x : Env n) :
    (narrow a b).limit.run x → a.limit.run x ∧ b.limit.run x := by
  simp only [run_iff,narrow,cap,normalized,Bool.and_eq_true,Bool.or_eq_true]
  grind

theorem conservative (a b : Demand n) (g : Review.Port n) (ok : admits (narrow a b) g) :
    admits a g ∧ admits b g := by
  have l : le a.dom (narrow a b).dom := fun i h => by simp [narrow,union,h]
  have r : le b.dom (narrow a b).dom := fun i h => by simp [narrow,union,h]
  exact ⟨⟨fun i u => ok.1 i (l i u),fun x h e =>
    (narrower a b x (ok.2 x (fun i u => l i (h i u)) e)).1⟩,
    ⟨fun i u => ok.1 i (r i u),fun x h e =>
    (narrower a b x (ok.2 x (fun i u => r i (h i u)) e)).2⟩⟩

def enabled (d : Demand n) (i : Fin n) :=
  !d.dom i || normalized d.limit i
theorem coordinates (d : Demand n) (g : Review.Port n) : admits d g ↔
    le d.dom g.admits ∧ (g.effect.base → d.limit.base) ∧
    le g.effect.takes (enabled d) := by
  constructor
  · rintro ⟨h,v⟩
    refine ⟨h,?_,?_⟩
    · intro b
      have t := v zero (by simp [le,zero]) ((run_iff _ _).mpr (.inl b))
      simpa [run_iff,zero] using t
    · intro i t
      cases u : d.dom i
      · simp [enabled,u]
      have z : le (single i) d.dom := by simp [le,single,u]
      have q := v (single i) z ((run_iff _ _).mpr (.inr ⟨i,t,by simp [single]⟩))
      simpa [enabled,u,normalized,run_iff,single] using q
  · rintro ⟨h,b,t⟩
    refine ⟨h,fun x m v => ?_⟩
    rw [run_iff] at v ⊢
    rcases v with q|⟨i,j,k⟩
    · exact .inl (b q)
    have u := t i j
    simp [enabled,m i k,normalized] at u
    exact u.imp_right fun w => ⟨i,w,k⟩
-- The mask cannot be reconstructed from an instantiated ordinary type.
def xOnly : Demand 2 := ⟨allOn,⟨false,single 0⟩⟩
def kOnly : Demand 2 := ⟨allOn,⟨false,single 1⟩⟩
def allVisible : Demand 2 := ⟨allOn,⟨false,allOn⟩⟩
def invokesX : Review.Port 2 := ⟨allOn,⟨false,single 0⟩⟩
theorem leak :
    admits allVisible invokesX ∧ ¬ admits kOnly invokesX ∧
    (kOnly.limit.run (single 0) = false ∧ invokesX.effect.run (single 0) = true) ∧
    ¬ admits (narrow kOnly allVisible) invokesX ∧
    ¬ admits (narrow xOnly kOnly) invokesX := by
  simp only [coordinates,le]
  decide

def p1 : Demand 1 := ⟨zero, ⟨false,zero⟩⟩
def p2 : Demand 1 := ⟨allOn, ⟨true,zero⟩⟩
def m1 : Demand 1 := ⟨zero, ⟨true,zero⟩⟩
theorem distinction :
    admits p1 Review.own ∧ admits p2 Review.own ∧
    ¬ admits (narrow p1 p2) Review.own ∧
    Review.own.effect.run m1.dom = false ∧
    Review.own.effect.run (narrow m1 p2).dom = true := by
  simp only [coordinates,le]
  decide
end Dep.Chapters
