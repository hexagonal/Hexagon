import Foundations.Choices.FieldsAtCut
namespace Policy
open Visible Shape Authority AppendModel.Net Eligibility Cuts

-- Resolved syntax. A product is modelled by a binary tree (including
-- nested literal/constructor payloads). A selection is a real stored slot.
inductive Expr
 | literal | ref | lam | compute
 | wrap (e : Expr)
 | pair (l r : Expr)
 | select (e : Expr)

open Expr

def finished (extend : Bool) : Expr → Bool
 | literal | ref | lam => true
 | compute => false
 | wrap x => finished extend x
 | pair l r => finished extend l && finished extend r
 | select x => extend && finished extend x

-- Independent permission for a whole, finished function at a root name.
-- 'ref' eligibility still depends on the origin's shared environment.
def direct : Expr → Bool
 | lam | ref => true
 | wrap x => direct x
 | _ => false

def allow (extend : Bool) (e : Expr) (outside constrained whole negative : Bool) :=
 !outside && (if constrained then whole && direct e else finished extend e || !negative)

theorem moreFinished (e : Expr) (h : finished false e) : finished true e := by
  induction e <;> simp_all [finished]

theorem constrained (e : Expr) (outside whole negative : Bool) :
    allow true e outside true whole negative = allow false e outside true whole negative := by
  simp [allow]

theorem exactGain (e : Expr) (outside constrainedArg whole negative : Bool) :
    (allow true e outside constrainedArg whole negative = true ∧
     allow false e outside constrainedArg whole negative = false) ↔
    outside = false ∧ constrainedArg = false ∧ negative = true ∧
    finished false e = false ∧ finished true e = true := by
  cases outside <;> cases constrainedArg <;> cases negative <;> simp [allow] <;> grind

theorem component (e : Expr) (outside c n : Bool) :
    allow true (.select e) outside c true n = allow true e outside c false n := by
  cases c <;> simp [allow,direct,finished]

theorem sibling : allow true (.pair .lam (.select .ref)) false false false true ∧
    allow false (.pair .lam (.select .ref)) false false false true = false := by decide

theorem refuses (b : Bool) (e : Expr) (c w n : Bool) :
    allow b e true c w n = false := by simp [allow]

-- The definition owns its unsolved choices. More eligible variables
-- cannot increase the set of choices that can be left to a later use.
def atBinding (b : Bool) (e : Expr) (c : Cut) : Cut :=
    {c with computed := !(finished b e)}

theorem fewerWaits (c : Cut) (need : Types)
    (w : (atBinding true (.select .ref) c).waits need) :
    (atBinding false (.select .ref) c).waits need := by
  intro i m
  have h := w m
  change i ∈ held c.fixed [] c.deps at h
  let rs := roots c.fixed c.result [] c.pending
  change i ∈ held rs [] c.deps
  apply (ExportCheck.closure (support c.fixed ++ []) c.deps).2.2
    (fun j => j ∈ held rs [] c.deps) _ (ExportCheck.closure (support rs ++ []) c.deps).2.1 i h
  intro j hj
  apply (ExportCheck.closure (support rs ++ []) c.deps).1
  simp only [List.append_nil,support,List.mem_flatMap] at hj ⊢
  obtain ⟨t,mem,x⟩ := hj
  exact ⟨t,List.mem_append_left _ mem,x⟩
end Policy
