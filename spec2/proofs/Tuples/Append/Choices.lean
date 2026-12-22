import Tuples.Append.Instances
import Records.Fields
namespace AppendModel.Choices
open Visible Shape Authority Authority.Fields

-- Receiver facts established in the original body, including information
-- about actual captures, are deliberately separate from call-site facts.
-- This fragment concerns field family choice, after the receiver is
-- identified. Field visibility and field types still have to be checked.
def permits (body calls : List Family) :=
  ∃ f, selection body = some f ∧ ∀ c ∈ calls, c = f
def individual (body calls : List Family) :=
  ∀ c ∈ calls, selection (c :: body) = some c
def combined (body calls : List Family) :=
  ∃ f, selection (body ++ calls) = some f

theorem bodyFirst (body calls : List Family) (f : Family)
    (h : selection body = some f) :
    permits body calls ↔ ∀ c ∈ calls, c = f := by
  simp [permits,h]

-- Even testing agreement between all calls is insufficient. For an independent
-- generalised receiver, a caller cannot choose the field interpretation.
theorem unanimousWrong (n : Nat) :
    individual [] [.nominal n] ∧ combined [] [.nominal n] ∧
    ¬ permits [] [.nominal n] := by
  simp [individual,combined,permits,selection]
theorem copiedChoiceWrong (n : Nat) :
    individual [] [.nominal n,.row] ∧ ¬ permits [] [.nominal n,.row] := by
  simp [individual,permits,selection]

-- A projection into a captured prefix has the same receiver for every
-- choice of local variables. Its independent family facts may be used.
theorem known (n : Nat) : permits [.nominal n] [.nominal n] ∧ permits [] [.row] := by
  simp [permits,selection]

-- A selected field has one type per instantiated receiver and label.
-- This consequence holds for every candidate table, so it can be
-- imposed before choosing among them. Tables for different receivers
-- cannot be assumed equal, even if their source text was identical.
def access (table : Table) (ρ : Sub) (key : String) (x : Shape) :=
  ∃ t, table key = some t ∧ act ρ x = act ρ t

theorem repeated (candidate : Table → Prop) (ρ : Sub) (k : String) (x y : Shape) :
    (∃ t, candidate t ∧ access t ρ k x ∧ access t ρ k y) ↔
    (∃ t, candidate t ∧ access t ρ k x) ∧ act ρ x = act ρ y := by
  constructor
  · rintro ⟨t,w,⟨a,m,u⟩,⟨b,n,v⟩⟩
    have h := Option.some.inj (m.symm.trans n)
    subst b
    exact ⟨⟨t,w,a,m,u⟩,u.trans v.symm⟩
  · rintro ⟨⟨t,w,⟨a,m,u⟩⟩,e⟩
    exact ⟨t,w,⟨a,m,u⟩,a,m,e.symm.trans u⟩

theorem distinct :
    ∃ t v : Table, access t hole "apply" (atom 1) ∧
      access v hole "apply" (atom 2) ∧ act hole (atom 1) ≠ act hole (atom 2) :=
  ⟨fun _ => some (atom 1),fun _ => some (atom 2),⟨_,rfl,rfl⟩,⟨_,rfl,rfl⟩,by decide⟩
end AppendModel.Choices
